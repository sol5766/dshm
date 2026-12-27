#!/usr/bin/env node
/**
 * 门禁：手机端按「主机 + 会话」隔离附件草稿（2026-12-27 真机优化）。
 *
 * 覆盖：
 *   1. 手机壳 bindMobileHost 后：切会话/切 Host 附件回执驻留内存、返回恢复、互不串；
 *   2. 删除/清空/发送成功只消费准确那批，失败保留，新加附件不受影响；
 *   3. 切换过程中的迟到上传/发送回执只落到原主机+原会话，清空后的陈旧上传不复活；
 *   4. 离线排队、flushOutbox、首页 sendPreparedPrompt 不污染/不消费会话附件草稿；
 *   5. 同主机重连保留草稿，非手机调用方保持原行为，不存 base64；
 *   6. hasMobileAttachmentDraft 按当前主机查询，供 Shell 过滤空白会话。
 *
 * Usage: node tools/check-mobile-attachment-scope.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const hubSource = readFileSync(ROOT + '/appstate/src/main/ets/store/SessionHub.ets', 'utf8');

function extract(source, pattern) {
  const match = source.match(pattern);
  assert.ok(match, 'missing source ' + pattern.source);
  return match[0];
}

function compile(source) {
  const methods = ['selectSession', 'selectSubagent', 'openFollowSession', 'cancelFollow', 'bindMobileHost',
    'mobileAttachmentDraftRevision', 'attachLocalFile', 'removeAttachment', 'clearAttachments', 'hasMobileAttachmentDraft',
    'sendPrompt', 'promptWasQueuedOffline', 'sendPreparedPrompt', 'sendPromptNow', 'flushOutbox', 'newPromptId']
    .map((name) => extract(source, new RegExp('^  (?:private )?(?:async )?' + name + '\\([\\s\\S]*?^  \\}', 'm')));
  const constants = ['FOLLOW_MAX_MESSAGES', 'PAGE_FALLBACK_INTERVAL_MS']
    .map((name) => extract(source, new RegExp('^const ' + name + ': number = \\d+;', 'm')));
  const code = [...constants, 'class Hub {', ...methods, '}', 'new Hub()'].join('\n');
  return stripTypeScriptTypes(code);
}

function scopeKey(host, session) {
  return host.length + ':' + host + ':' + session;
}

function createGlobals() {
  let serial = 0;
  return {
    setTimeout: () => ++serial,
    clearTimeout: () => {},
    PromptMode: { QUEUE: 'queue', STEER: 'steer' },
    getArray: (obj, key) => obj[key],
    getRecord: (obj, key) => obj[key],
    getString: (obj, key) => obj[key],
    getNumber: (obj, key) => obj[key],
    SESSION_FOLLOW_ENDPOINT: 'follow',
    argsFor: (_, args) => args,
    followSubagentAddress: (parentSessionId, childSessionId, mode) =>
      ({ kind: 'subagent', parentSessionId: parentSessionId, childSessionId: childSessionId, mode: mode }),
    fileUploadEndpoint: () => 'upload',
    fileUploadPayload: (sessionId, base64, name) => ({ sessionId: sessionId, base64: base64, name: name }),
    projectFileUpload: (value) => value,
    friendlyFailure: (code, message) => 'fail:' + code + ':' + message,
    textPart: (text) => ({ kind: 'text', text: text }),
    filePart: (receiptId) => ({ kind: 'file', receiptId: receiptId }),
    promptPayload: (requestId, sessionId, mode, content) =>
      ({ requestId: requestId, sessionId: sessionId, mode: mode, content: content }),
    SESSION_PROMPT_ENDPOINT: 'prompt',
    projectSessionPrompt: (value) => value,
    mintRequestId: () => 'req-' + (++serial)
  };
}

async function createFixture(code, options = {}) {
  const mobile = options.mobile !== false;
  const state = { notifyCount: 0, calls: [] };
  const hooks = new Map();
  let uploadSeq = 0;
  let serial = 0;
  const api = runInNewContext(code, Object.assign(createGlobals(), {
    setTimeout: () => ++serial,
    clearTimeout: () => {}
  }));
  const conn = {
    call(endpoint, args) {
      state.calls.push({ endpoint: endpoint, args: args });
      let reply;
      if (endpoint === 'upload') {
        uploadSeq++;
        const label = args && args.name ? args.name : 'file';
        reply = { ok: true, value: { receiptId: 'rcpt-' + uploadSeq + '-' + label, file: { name: label, bytes: 11 } } };
      } else if (endpoint === 'prompt') {
        reply = { ok: true, value: { accepted: true } };
      } else {
        reply = { ok: true, value: {} };
      }
      const hook = hooks.get(endpoint);
      if (hook !== undefined) {
        return Promise.resolve(hook(reply));
      }
      return Promise.resolve(reply);
    },
    openStream() {
      return () => {};
    }
  };
  Object.assign(api, {
    mobileHostId: '', hostRevision: 0, selectedSessionId: '', selectedSubagentParentId: '',
    selectedSubagentMode: '', outboxList: [], parkedOutboxes: new Map(), attachmentList: [],
    attachmentClearSeq: 0, attachmentRevision: 0, unaryReady: true, lastError: '', running: false, turnSettling: false,
    promptQueuedOffline: false, followEpoch: 0, followLastSeq: -1, followAwaitingSnapshot: true,
    followResyncs: 0, followCancel: undefined, historyLoading: false, historyTimer: -1,
    historyPageRequest: 0, trajectoryList: [], commands: [], commandsFor: '', goalText: '',
    goalNote: '', queuedItems: [], jobs: [], sessions: [], pendingList: [],
    record() {},
    notify() { state.notifyCount++; },
    stopRunWatch() {},
    startRunWatch() {},
    captureRunStart() {},
    cancelFollow() {
      this.followEpoch = this.followEpoch + 1;
      this.followCancel = undefined;
    },
    finishHistoryLoading() { this.historyLoading = false; },
    dropPressPrefetch() {},
    ensurePageFallback() {},
    refreshTrajectoryByPage() { return Promise.resolve(false); },
    refreshFeedback() {},
    refreshSessionScoped() {},
    applySessionProjections() {},
    cursorOfSession: () => 100,
    conn: conn
  });

  const fixture = {
    api: api,
    state: state,
    hooks: hooks,
    pause(endpoint) {
      const deferred = Promise.withResolvers();
      hooks.set(endpoint, (reply) => {
        hooks.delete(endpoint);
        return deferred.promise.then((override) => override !== undefined ? override : reply);
      });
      return (override) => {
        hooks.delete(endpoint);
        deferred.resolve(override);
      };
    },
    reply(endpoint, makeReply) {
      hooks.set(endpoint, (reply) => makeReply(reply));
    },
    releaseAll() {
      hooks.clear();
    }
  };
  if (mobile) {
    api.bindMobileHost('');
  }
  await api.selectSession('A');
  return fixture;
}

function activeNames(f) {
  return Array.from(f.api.attachmentList, (item) => item.name);
}

function parkedNames(f, host, session) {
  const drafts = f.api.parkedAttachments;
  if (drafts === undefined) {
    return undefined;
  }
  const parked = drafts.get(scopeKey(host, session));
  return parked === undefined ? undefined : Array.from(parked, (item) => item.name);
}

function parkedKeyCount(f) {
  const drafts = f.api.parkedAttachments;
  return drafts === undefined ? 0 : drafts.size;
}

function assertNoBase64(f) {
  const stored = [];
  for (const item of f.api.attachmentList) {
    stored.push(item);
  }
  const drafts = f.api.parkedAttachments;
  if (drafts !== undefined) {
    for (const arr of drafts.values()) {
      for (const item of arr) {
        stored.push(item);
      }
    }
  }
  for (const item of stored) {
    assert.deepEqual(Object.keys(item).sort(), ['bytes', 'mediaType', 'name', 'receiptId'],
      '附件草稿只能驻留回执与展示字段，不得保存 base64');
    assert.equal(JSON.stringify(item).includes('BASE64_SECRET'), false, 'base64 不得泄漏到内存草稿');
  }
}

async function addFile(f, name, staged) {
  return await f.api.attachLocalFile(name, 'BASE64_SECRET_' + name, 11, 'text/plain', staged);
}

function promptParts(f, index = -1) {
  const prompts = f.state.calls.filter((entry) => entry.endpoint === 'prompt');
  const chosen = index < 0 ? prompts[prompts.length + index] : prompts[index];
  assert.ok(chosen, 'missing prompt call');
  return Array.from(chosen.args.content, (part) => part.kind === 'file' ? part.receiptId : part.text);
}

const trace = (label) => {
  if (process.env.DEBUG_SCOPE === '1') {
    console.error('[scope] ' + label);
  }
};

async function verify(source) {
  // 公开 API 保留，并新增公开 hasMobileAttachmentDraft。
  assert.match(source, /^  hasMobileAttachmentDraft\(sessionId: string\): boolean \{/m,
    'hasMobileAttachmentDraft 必须是公开方法');
  assert.equal(/private\s+hasMobileAttachmentDraft/.test(source), false, 'hasMobileAttachmentDraft 不能是 private');
  for (const apiName of ['bindMobileHost', 'attachLocalFile', 'removeAttachment', 'clearAttachments',
    'sendPrompt', 'sendPreparedPrompt', 'newPromptId']) {
    assert.ok(new RegExp('^  (?:private )?(?:async )?' + apiName + '\\(', 'm').test(source),
      '既有公开 API 不能丢失: ' + apiName);
  }

  const code = compile(source);

  {
    const f = await createFixture(code);
    const before = f.api.mobileAttachmentDraftRevision();
    await f.api.attachLocalFile('photo.jpg', 'cWE=', 2, 'image/jpeg', undefined, 'file://qa/image');
    assert.ok(f.api.mobileAttachmentDraftRevision() > before);
    assert.equal(f.api.attachmentList[0].previewUri, 'file://qa/image');
    await f.api.selectSession('B');
    assert.equal(f.api.attachmentList.length, 0);
    await f.api.selectSession('A');
    assert.equal(f.api.attachmentList[0].previewUri, 'file://qa/image');
    const id = f.api.attachmentList[0].receiptId;
    await f.api.sendPrompt('scope');
    assert.deepEqual(promptParts(f), ['scope', id]);
    assert.equal(f.api.attachmentList.length, 0);
  }
  trace('section1');
  // 1) 非手机调用方保持原行为：切会话清空，迟到上传拒绝且不落暂存。
  {
    const f = await createFixture(code, { mobile: false });
    await addFile(f, 'legacy-a1');
    assert.deepEqual(activeNames(f), ['legacy-a1']);
    await f.api.selectSession('B');
    assert.deepEqual(activeNames(f), [], '非手机调用方切会话仍应清空附件');
    assert.equal(f.api.hasMobileAttachmentDraft('A'), false);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), [], '非手机调用方返回原会话不恢复附件');
    const release = f.pause('upload');
    const pending = addFile(f, 'legacy-late');
    await nextTurn();
    await f.api.selectSession('B');
    release();
    const outcome = await pending;
    assert.equal(outcome.ok, false, '非手机调用方迟到上传仍应拒绝');
    assert.deepEqual(activeNames(f), []);
    assert.equal(parkedKeyCount(f), 0, '非手机调用方不应创建暂存草稿');
    assertNoBase64(f);
  }

  trace('section2');
  // 2) 手机端切会话：按主机+会话隔离，返回原会话恢复，删除/清空互不影响。
  {
    const f = await createFixture(code);
    const added = await addFile(f, 'a1');
    assert.equal(added.ok, true);
    assert.deepEqual(activeNames(f), ['a1']);
    assert.equal(f.api.hasMobileAttachmentDraft('A'), true);
    assert.equal(f.api.hasMobileAttachmentDraft('B'), false);
    assert.equal(parkedKeyCount(f), 0, '当前会话的草稿不应在暂存表留副本');
    assertNoBase64(f);

    await f.api.selectSession('B');
    assert.deepEqual(activeNames(f), [], '切到 B 不能带入 A 的附件');
    assert.equal(f.api.hasMobileAttachmentDraft('A'), true, 'A 的附件草稿应驻留暂存');
    assert.equal(f.api.hasMobileAttachmentDraft('B'), false);
    assert.deepEqual(parkedNames(f, '', 'A'), ['a1']);
    assertNoBase64(f);

    await addFile(f, 'b1');
    assert.deepEqual(activeNames(f), ['b1']);
    assert.equal(f.api.hasMobileAttachmentDraft('A'), true);
    assert.equal(f.api.hasMobileAttachmentDraft('B'), true);

    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['a1'], '返回 A 应恢复原附件，且不混入 B 的附件');
    assert.equal(f.api.hasMobileAttachmentDraft('B'), true);
    assert.equal(parkedNames(f, '', 'A'), undefined, '恢复后应清理暂存键避免泄漏');
    assert.deepEqual(parkedNames(f, '', 'B'), ['b1']);

    await addFile(f, 'a2');
    assert.deepEqual(activeNames(f), ['a1', 'a2']);
    f.api.removeAttachment(f.api.attachmentList[0].receiptId);
    assert.deepEqual(activeNames(f), ['a2'], '删除只移除当前会话的准确回执');
    f.api.removeAttachment('missing-receipt');
    assert.deepEqual(activeNames(f), ['a2'], '删除不存在的回执不影响现有附件');
    assert.deepEqual(parkedNames(f, '', 'B'), ['b1'], '删除当前会话附件不能触碰其它会话暂存');

    await f.api.selectSession('B');
    assert.deepEqual(activeNames(f), ['b1']);
    f.api.clearAttachments();
    assert.deepEqual(activeNames(f), [], '清空只清当前会话');
    assert.deepEqual(parkedNames(f, '', 'A'), ['a2'], '清空 B 不能清掉 A 暂存的附件');
    assert.equal(f.api.hasMobileAttachmentDraft('A'), true);
    assert.equal(f.api.hasMobileAttachmentDraft('B'), false);
    assertNoBase64(f);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['a2']);
    await f.api.selectSession('B');
    assert.deepEqual(activeNames(f), []);
  }

  trace('section3');
  // 3) 上传中切会话：迟到成功回执只落入原会话暂存，不污染当前会话；失败保留原草稿。
  {
    const f = await createFixture(code);
    await addFile(f, 'a1');
    const release = f.pause('upload');
    const pending = addFile(f, 'late');
    await nextTurn();
    await f.api.selectSession('B');
    await addFile(f, 'b1');
    assert.deepEqual(activeNames(f), ['b1']);
    release();
    const outcome = await pending;
    assert.equal(outcome.ok, true, '手机端切换中的迟到上传应归入原会话草稿');
    assert.deepEqual(activeNames(f), ['b1'], '迟到回执不能污染新会话');
    assert.deepEqual(parkedNames(f, '', 'A'), ['a1', 'late']);
    assert.equal(f.api.hasMobileAttachmentDraft('A'), true);
    assertNoBase64(f);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['a1', 'late'], '返回 A 后应看到完整草稿');
    await f.api.selectSession('B');
    assert.deepEqual(activeNames(f), ['b1']);

    // 上传失败：两边的草稿都保留，不新增回执。
    await f.api.selectSession('A');
    const failRelease = f.pause('upload');
    const failing = addFile(f, 'failed');
    await nextTurn();
    await f.api.selectSession('B');
    failRelease({ ok: false, error: { code: 'upload_failed', message: 'boom' } });
    const failed = await failing;
    assert.equal(failed.ok, false);
    assert.deepEqual(activeNames(f), ['b1']);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['a1', 'late'], '上传失败应保留原草稿');
  }

  trace('section4');
  // 4) 清空后的陈旧上传回执不复活；清空只影响准确地那批与当前会话/主机。
  {
    const f = await createFixture(code);
    await addFile(f, 'a1');
    await f.api.selectSession('B');
    await addFile(f, 'b1');
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['a1']);
    const release = f.pause('upload');
    const pending = addFile(f, 'stale');
    await nextTurn();
    f.api.clearAttachments();
    assert.deepEqual(activeNames(f), []);
    assert.deepEqual(parkedNames(f, '', 'B'), ['b1'], '清空 A 不能清掉 B 的暂存草稿');
    await f.api.selectSession('B');
    release();
    const outcome = await pending;
    assert.equal(outcome.ok, false, '清空后才返回的陈旧上传必须丢弃');
    assert.deepEqual(activeNames(f), ['b1']);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), [], '陈旧上传不能让已清空的草稿复活');
    assert.equal(f.api.hasMobileAttachmentDraft('A'), false);
    assert.equal(parkedKeyCount(f), 1, '只剩 B 的暂存草稿');

    // 清空后重新添加的新附件正常生效。
    await addFile(f, 'fresh');
    assert.deepEqual(activeNames(f), ['fresh']);
    assertNoBase64(f);
  }

  trace('section5');
  // 5) 发送成功只消费准确那批；失败保留；新加附件不受影响；切换中的迟到确认消费原会话草稿。
  {
    const f = await createFixture(code);
    await addFile(f, 'a1');
    f.reply('prompt', () => ({ ok: false, error: { code: 'send_failed', message: 'no' } }));
    const failed = await f.api.sendPrompt('hello');
    assert.equal(failed, false);
    assert.deepEqual(activeNames(f), ['a1'], '发送失败必须保留附件');
    f.hooks.clear();

    const releaseOk = f.pause('prompt');
    const sending = f.api.sendPrompt('hello');
    await nextTurn();
    assert.deepEqual(promptParts(f), ['hello', f.api.attachmentList[0].receiptId]);
    await addFile(f, 'a2');
    releaseOk();
    assert.equal(await sending, true);
    assert.deepEqual(activeNames(f), ['a2'], '发送成功只消费发出的那批，保留新加附件');
    assert.equal(f.api.running, true);

    // 未获 accepted（ok=true, accepted=false）也属于失败：保留附件。
    f.reply('prompt', () => ({ ok: true, value: { accepted: false } }));
    assert.equal(await f.api.sendPrompt('not-accepted'), false);
    assert.deepEqual(activeNames(f), ['a2'], '发送未获确认必须保留附件');
    f.hooks.clear();

    // 迟到成功确认：切换会话后返回，只消费发起时的 A 草稿，不碰 B。
    await f.api.selectSession('B');
    await addFile(f, 'b1');
    await f.api.selectSession('A');
    const releaseLate = f.pause('prompt');
    const lateSend = f.api.sendPrompt('late-ok');
    await nextTurn();
    await f.api.selectSession('B');
    await addFile(f, 'b2');
    assert.deepEqual(activeNames(f), ['b1', 'b2']);
    const runningBefore = f.api.running;
    releaseLate();
    assert.equal(await lateSend, true);
    assert.deepEqual(activeNames(f), ['b1', 'b2'], '迟到发送成功不能消费新会话的附件');
    assert.equal(f.api.running, runningBefore, '迟到回执不能把新会话标记为运行中');
    assert.equal(f.api.hasMobileAttachmentDraft('A'), false, '迟到成功应消费原会话已发送的那批');
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), []);
    await f.api.selectSession('B');
    assert.deepEqual(activeNames(f), ['b1', 'b2']);
    assertNoBase64(f);

    // 迟到失败：不把错误泄漏到新会话，原会话附件保留。
    await f.api.selectSession('A');
    await addFile(f, 'a3');
    await f.api.selectSession('B');
    await f.api.selectSession('A');
    const releaseLateFail = f.pause('prompt');
    const lateFail = f.api.sendPrompt('late-fail');
    await nextTurn();
    await f.api.selectSession('B');
    f.api.lastError = '';
    releaseLateFail({ ok: false, error: { code: 'late_fail', message: 'boom' } });
    assert.equal(await lateFail, false);
    assert.equal(f.api.lastError, '', '迟到失败不能污染当前会话错误提示');
    assert.deepEqual(activeNames(f), ['b1', 'b2']);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['a3'], '迟到失败应保留原会话附件');
  }

  trace('section6');
  // 6) 离线排队、flushOutbox、首页 sendPreparedPrompt 不消费/污染会话附件草稿。
  {
    const f = await createFixture(code);
    await addFile(f, 'a1');
    f.api.unaryReady = false;
    for (const draft of ['请查看附件', 'mixed']) {
      assert.equal(await f.api.sendPrompt(draft), false);
      assert.equal(f.api.promptWasQueuedOffline(), false);
      assert.equal(f.api.outboxList.length, 0, '离线不能把带附件的消息降级成纯文本');
      assert.deepEqual(activeNames(f), ['a1']);
    }
    f.api.unaryReady = true;
    f.api.clearAttachments();
    f.api.unaryReady = false;
    assert.equal(await f.api.sendPrompt('offline text'), false);
    assert.equal(f.api.outboxList.length, 1);
    assert.equal(f.api.promptWasQueuedOffline(), true);
    f.api.unaryReady = true;
    await addFile(f, 'a1');
    await f.api.flushOutbox();
    assert.equal(f.api.outboxList.length, 0);
    assert.deepEqual(promptParts(f, 0), ['offline text'], '离线补发不能携带引用未消费的附件');
    assert.deepEqual(activeNames(f), ['a1'], 'flushOutbox 不能消费附件草稿');

    // 首页 sendPreparedPrompt：使用它自己的 staged 回执，不读/不消费详情草稿。
    const staged = [{ receiptId: 'home-receipt', name: 'home', bytes: 3, mediaType: 'text/plain' }];
    const requestId = f.api.newPromptId();
    assert.equal(await f.api.sendPreparedPrompt('A', 'home text', staged, requestId), true);
    assert.deepEqual(promptParts(f, -1), ['home text', 'home-receipt']);
    assert.deepEqual(activeNames(f), ['a1'], '首页发送成功不能清掉当前会话详情附件');
    assert.equal(f.api.hasMobileAttachmentDraft('A'), true);

    f.reply('prompt', () => ({ ok: false, error: { code: 'home_failed', message: 'no' } }));
    assert.equal(await f.api.sendPreparedPrompt('A', 'home fail', staged, f.api.newPromptId()), false);
    assert.deepEqual(activeNames(f), ['a1'], '首页发送失败不能改动详情附件');
    assert.equal(staged.length, 1, '首页回执数组由调用方保留');
    f.hooks.clear();

    // 首页上传暂存（staged）失败/切换时：只改调用方数组，不创建/污染会话草稿。
    const homeStaged = [];
    const releaseHomeUpload = f.pause('upload');
    const homeUpload = addFile(f, 'home-upload', homeStaged);
    await nextTurn();
    await f.api.selectSession('B');
    releaseHomeUpload();
    const homeOutcome = await homeUpload;
    assert.equal(homeOutcome.ok, false, '首页暂存上传切换会话时仍是失败，由首页保留输入');
    assert.equal(homeStaged.length, 0);
    assert.deepEqual(activeNames(f), []);
    assert.deepEqual(parkedNames(f, '', 'A'), ['a1'], '首页暂存上传不能污染详情草稿');
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['a1']);
  }

  trace('section7');
  // 7) 切 Host 隔离、同主机重连、迟到上传跨 Host 回落原 Host；不存 base64。
  {
    const f = await createFixture(code);
    await addFile(f, 'local-a1');
    f.api.bindMobileHost('remote');
    assert.equal(f.api.selectedSessionId, '');
    assert.deepEqual(activeNames(f), []);
    assert.equal(f.api.hasMobileAttachmentDraft('A'), false, '当前主机的查询不能看到其它主机的暂存草稿');
    assert.deepEqual(parkedNames(f, '', 'A'), ['local-a1']);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), [], '远端同名会话不能串入本机草稿');
    await addFile(f, 'remote-a1');
    assert.deepEqual(activeNames(f), ['remote-a1']);
    assert.equal(f.api.hasMobileAttachmentDraft('A'), true);

    // 同主机重连：不清空当前会话/暂存草稿，hostRevision 不变。
    const revision = f.api.hostRevision;
    f.api.bindMobileHost('remote');
    assert.equal(f.api.hostRevision, revision);
    assert.equal(f.api.selectedSessionId, 'A');
    assert.deepEqual(activeNames(f), ['remote-a1']);

    f.api.bindMobileHost('');
    assert.deepEqual(parkedNames(f, 'remote', 'A'), ['remote-a1']);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['local-a1'], '切回本机应恢复本机草稿');
    f.api.bindMobileHost('remote');
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['remote-a1'], '再切远端仍恢复远端草稿');
    assertNoBase64(f);

    // 上传途中切 Host：迟到回执只回原 Host 原会话，不污染新 Host。
    await addFile(f, 'remote-before-late');
    const release = f.pause('upload');
    const pending = addFile(f, 'remote-late');
    await nextTurn();
    f.api.bindMobileHost('');
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['local-a1']);
    release();
    const outcome = await pending;
    assert.equal(outcome.ok, true);
    assert.deepEqual(activeNames(f), ['local-a1'], '跨 Host 迟到回执不能污染当前 Host 会话');
    assert.deepEqual(parkedNames(f, 'remote', 'A'), ['remote-a1', 'remote-before-late', 'remote-late']);
    f.api.bindMobileHost('remote');
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['remote-a1', 'remote-before-late', 'remote-late']);
    assertNoBase64(f);

    // 清空远端当前会话不影响本机同名会话暂存。
    f.api.clearAttachments();
    f.api.bindMobileHost('');
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['local-a1']);
  }

  trace('section8');
  // 8) 同主机重连在首次 bind('')（空 id）时也保留草稿，且不会泄漏空暂存键。
  {
    const f = await createFixture(code);
    await addFile(f, 'keep');
    await f.api.selectSession('B');
    await addFile(f, 'b-keep');
    f.api.bindMobileHost('');
    assert.deepEqual(activeNames(f), ['b-keep']);
    assert.deepEqual(parkedNames(f, '', 'A'), ['keep']);
    await f.api.selectSession('A');
    assert.deepEqual(activeNames(f), ['keep']);
    assert.equal(parkedNames(f, '', 'A'), undefined, '当前会话恢复后暂存表不应留副本');
    assert.deepEqual(parkedNames(f, '', 'B'), ['b-keep']);
    assert.equal(parkedKeyCount(f), 1, '暂存表只保留非当前会话的草稿');
  }
}

const MUTANTS = [
  ['hasMobileAttachmentDraft 永远返回 false',
    'return current !== undefined && current.length > 0;',
    'return false;'],
  ['hasMobileAttachmentDraft 不查暂存',
    'const parked: PendingAttachment[] | undefined = drafts.get(key);',
    'const parked: PendingAttachment[] | undefined = undefined;'],
  ['手机端切会话不启用隔离',
    'if (this.mobileAttachmentScoped === true) {\n        // 手机端按「主机 + 会话」暂存回执',
    'if (false) {\n        // 手机端按「主机 + 会话」暂存回执'],
  ['切会话不回填原会话草稿',
    'const restored: PendingAttachment[] | undefined = drafts.get(nextKey);',
    'const restored: PendingAttachment[] | undefined = undefined;'],
  ['离开会话时不暂存草稿',
    'drafts.set(oldKey, currentFiles);',
    'drafts.delete(oldKey);'],
  ['切 Host 时不暂存草稿',
    'drafts.set(previousKey, currentFiles);',
    'drafts.delete(previousKey);'],
  ['切换中迟到上传不落原会话',
    'drafts.set(scopeKey, nextParked);',
    'drafts.delete(scopeKey);'],
  ['删除附件忽略回执匹配',
    'if (current[i].receiptId !== receiptId) {',
    'if (true) {'],
  ['清空当前会话误清所有暂存',
    'const drafts: Map<string, PendingAttachment[]> | undefined = this.parkedAttachments;\n      if (drafts !== undefined) {\n        drafts.delete(key);\n      }\n    }\n    const current: PendingAttachment[] | undefined = this.attachmentList;',
    'const drafts: Map<string, PendingAttachment[]> | undefined = this.parkedAttachments;\n      if (drafts !== undefined) {\n        drafts.clear();\n      }\n    }\n    const current: PendingAttachment[] | undefined = this.attachmentList;'],
  ['清空不推进世代',
    'stamps.set(key, nextSeq);',
    'stamps.delete(key);'],
  ['发送失败也消费附件',
    'if (accepted && scoped && files.length > 0) {',
    'if (scoped && files.length > 0) {'],
  ['发送成功清空整份草稿',
    'const remaining: PendingAttachment[] = current.filter(\n            (item: PendingAttachment): boolean => files.indexOf(item) < 0);',
    'const remaining: PendingAttachment[] = [];'],
  ['迟到成功不消费原会话暂存',
    'const parked: PendingAttachment[] | undefined = drafts.get(targetKey);',
    'const parked: PendingAttachment[] | undefined = undefined;'],
  ['迟到失败/成功污染当前会话状态',
    'if (revision !== this.hostRevision || sessionId !== this.selectedSessionId) {\n      return accepted;\n    }',
    'if (false) {\n      return accepted;\n    }'],
  ['切 Host 同 id 重连误清当前草稿',
    'if (id === this.mobileHostId) {\n      return;\n    }',
    'if (id === this.mobileHostId) {\n      this.selectedSessionId = \'\';\n      return;\n    }']
];

if (process.argv.includes('--self-test')) {
  for (const [name, from, to] of MUTANTS) {
    assert.ok(hubSource.includes(from), '自测变异锚点缺失：' + name);
    const mutated = hubSource.replace(from, to);
    assert.notEqual(mutated, hubSource, '自测变异未生效：' + name);
    await assert.rejects(() => verify(mutated), '自测变异应被检查发现：' + name);
  }
}

await verify(hubSource);
console.log(`PASS 手机附件草稿按主机+会话隔离（${process.argv.includes('--self-test') ? MUTANTS.length + ' 项自测变异' : '基础验证'}）`);