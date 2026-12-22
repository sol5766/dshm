#!/usr/bin/env node
/**
 * 门禁：右坞独立插件提交（`conversation.input.right`）的隔离回放（P1.1）。
 *
 * 【守什么】右槽插件动作是另一路发送入口：准入后走宿主既有冻结发送链，把本右坞会话
 * 暂存的附件与引用片段并入本次提交。成功只清本右坞会话的草稿与已发附件；失败/未知结果
 * 保留草稿与附件。主栏草稿、主栏附件与其他会话一律不触碰。
 *
 * 【边界】
 *   · 准入守卫：宿主绑定、目标会话、页面可见、许可、忙碌/停止、加载态、endpoint 授权；
 *   · 一次性令牌与迟到回执重验：会话/绑定/目标/可见性/许可一变即作废，stale callback 不发；
 *   · 暂存件与整包载荷：畸形回执/名称、越界引用偏移、超限附件/引用条数、超限载荷一律拒发；
 *   · 旧协议兼容：只传 snapshot/text 的旧调用方仍然成立，载荷为可选第三参；
 *   · 隔离：主栏草稿/附件在任何臂都不被读改写。
 *
 * 对照臂（--self-test）：删掉任一守卫或清场分支 ⇒ 必须判红。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { getArray, getNumber, getString, isRecord } from './lib/ets-runtime.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

const PROXY_SOURCE = read('dshcompat/src/main/ets/InputOverlayProxy.ets');
const SURFACE_SOURCE = read('entry/src/main/ets/desktop/DesktopNativePluginSurface.ets');
const CLIENT_SOURCE = read('hostcore/plugins/dshm-native-plugin-surface/lib/client.js');
const DOCK_SOURCE = read('entry/src/main/ets/desktop/DesktopDockChatPane.ets');
const WORKSPACE_SOURCE = read('entry/src/main/ets/pages/DesktopWorkspace.ets');

const SESSION_PROMPT_ENDPOINT = 'session/prompt';
const PAYLOAD_MAX_CHARS = 8192;
const PAYLOAD_MAX_ATTACHMENTS = 32;
const PAYLOAD_MAX_REFERENCES = 32;
const TEXT_MAX = 4096;

/* ── 与 ArkTS 侧同口径的暂存件/载荷外形校验 ─────────────────────────────── */

function wellFormed(draft, files) {
  for (const file of files) {
    if (file.receiptId === undefined || file.name === undefined ||
      file.receiptId.length === 0 || file.name.length === 0) { return false; }
  }
  for (const reference of draft.references) {
    const start = Number.isFinite(reference.start) ? reference.start : -1;
    const end = Number.isFinite(reference.end) ? reference.end : -1;
    if (start < 0 || end < start || end > draft.text.length) { return false; }
  }
  return true;
}

function serializePrompt(draft) {
  const quotes = draft.references.filter((reference) => reference.kind === 'quote');
  if (quotes.length === 0) { return draft.text; }
  const segments = [];
  let cursor = 0;
  for (const quote of quotes) {
    const plain = draft.text.slice(cursor, quote.start).trim();
    if (plain) { segments.push(plain); }
    segments.push(draft.text.slice(quote.start, quote.end));
    cursor = quote.end;
  }
  const rest = draft.text.slice(cursor).trim();
  if (rest) { segments.push(rest); }
  return segments.join('\n\n');
}

function decodePayload(payloadJson) {
  if (payloadJson === undefined || payloadJson.trim().length === 0) {
    return { attachments: [], references: [] };
  }
  if (payloadJson.length > PAYLOAD_MAX_CHARS) { return undefined; }
  let root;
  try { root = JSON.parse(payloadJson); } catch (_) { return undefined; }
  if (!isRecord(root)) { return undefined; }
  const rawAttachments = getArray(root, 'attachments') ?? [];
  if (rawAttachments.length > PAYLOAD_MAX_ATTACHMENTS) { return undefined; }
  const attachments = [];
  for (const item of rawAttachments) {
    if (!isRecord(item)) { return undefined; }
    const receiptId = getString(item, 'receiptId');
    const name = getString(item, 'name');
    const bytes = getNumber(item, 'bytes');
    const mediaType = getString(item, 'mediaType');
    if (receiptId === undefined || receiptId.trim().length === 0 || receiptId.length > 4096 ||
      name === undefined || name.trim().length === 0 || name.length > 4096 ||
      bytes === undefined || !Number.isFinite(bytes) || bytes < 0 ||
      mediaType === undefined || mediaType.trim().length === 0 || mediaType.length > 256) {
      return undefined;
    }
    attachments.push({ receiptId, name, bytes, mediaType });
  }
  const rawReferences = getArray(root, 'references') ?? [];
  if (rawReferences.length > PAYLOAD_MAX_REFERENCES) { return undefined; }
  const references = [];
  for (const item of rawReferences) {
    if (!isRecord(item)) { return undefined; }
    const start = getNumber(item, 'start');
    const end = getNumber(item, 'end');
    const kind = getString(item, 'kind');
    const label = getString(item, 'label');
    if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end) ||
      !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start ||
      kind === undefined || kind.trim().length === 0 ||
      label === undefined || label.trim().length === 0 || label.length > 4096) {
      return undefined;
    }
    references.push({ start, end, kind, label });
  }
  return { attachments, references };
}

function mergeFiles(staged, extra) {
  const out = staged.map((file) => ({
    receiptId: file.receiptId, name: file.name, bytes: file.bytes, mediaType: file.mediaType
  }));
  const seen = new Set(staged.map((file) => file.receiptId));
  for (const item of extra) {
    if (seen.has(item.receiptId)) { continue; }
    seen.add(item.receiptId);
    out.push({ receiptId: item.receiptId, name: item.name, bytes: item.bytes, mediaType: item.mediaType });
  }
  return out;
}

function mergeRefs(staged, extra) {
  const out = staged.map((reference) => ({
    start: reference.start, end: reference.end, kind: reference.kind, label: reference.label
  }));
  const seen = new Set(staged.map((reference) =>
    `${reference.start}:${reference.end}:${reference.kind}:${reference.label}`));
  for (const item of extra) {
    if (item.start < 0 || item.end < item.start) { continue; }
    const key = `${item.start}:${item.end}:${item.kind}:${item.label}`;
    if (seen.has(key)) { continue; }
    seen.add(key);
    out.push({ start: item.start, end: item.end, kind: item.kind, label: item.label });
  }
  return out;
}

function sameDraft(a, b) {
  return a.text === b.text && a.references.length === b.references.length &&
    a.references.every((reference, index) => {
      const other = b.references[index];
      return reference.start === other.start && reference.end === other.end &&
        reference.kind === other.kind && reference.label === other.label;
    });
}

/* ── 离线 VM 夹具：镜像 DesktopDockChatPane.submitInputRight 的判定与清场 ── */

function make(overrides = {}) {
  const calls = { run: [], allowed: [], send: [], readDraft: [], writeDraft: [],
    readAttachments: [], writeAttachments: [], feedback: [], exportLog: [], main: [] };
  const control = { approval: overrides.approval !== false };
  const mainDraft = { text: '主栏未发草稿', references: [] };
  const mainAttachments = [{ receiptId: 'main-a', name: 'main.txt', bytes: 3 }];
  const draft = { text: overrides.draftText ?? '右坞暂存草稿', references: overrides.references ?? [] };
  const attachments = (overrides.attachments ?? []).map((file) => ({ ...file }));
  const binding = {
    conversation: {
      send(id, prompt, files, exportLog, feedback, alternate) {
        calls.send.push({ id, prompt, files, alternate });
        // 模拟发送完成后会话快照刷新：父层重建 actions 对象，清场必须使用当前 actions。
        pane.actions = { ...pane.actions };
        return Promise.resolve(overrides.sendResult ?? '');
      }
    }
  };
  const actions = {
    run(id, operation) {
      calls.run.push(id);
      pane.busy = true;
      return Promise.resolve().then(() => operation(id));
    },
    composerActionAllowed(id, endpoint) {
      calls.allowed.push([id, endpoint]);
      return control.approval && id === 'dock-1' && endpoint === SESSION_PROMPT_ENDPOINT;
    },
    exportLog(id) { calls.exportLog.push(id); return Promise.resolve(''); },
    feedback(id, conversation) { calls.feedback.push([id, conversation]); return Promise.resolve(''); },
    readDraft(id) { calls.readDraft.push(id); return id === 'dock-1' ? draft : mainDraft; },
    writeDraft(id, value) {
      calls.writeDraft.push([id, value]);
      if (id === 'dock-1') { draft.text = value.text; draft.references = value.references.map((r) => ({ ...r })); }
    },
    readAttachments(id) { calls.readAttachments.push(id); return id === 'dock-1' ? attachments : mainAttachments; },
    writeAttachments(id, files) {
      calls.writeAttachments.push([id, files]);
      if (id === 'dock-1') { attachments.splice(0, attachments.length, ...files.map((f) => ({ ...f }))); }
    }
  };
  const pane = {
    actions, binding, target: { id: 'dock-1' }, snapshot: { sessionId: 'dock-1', loading: false },
    shown: true, pluginPageVisible: true, pluginCompatible: true,
    pluginLaunchUrl: 'http://127.0.0.1:19090/', composerPromptAllowed: true,
    busy: false, stopping: false, draft, attachments, generation: 1, problem: '',
    sendComposerPayload(text) { calls.main.push(text); return true; }
  };
  // 拒绝臂覆盖面板判据字段；保留 draft/attachments/actions/binding/control 等夹具内部句柄。
  const { draftText, references, attachments: _files, approval: _approval, sendResult: _result,
    text: _text, ...panelOverrides } = overrides;
  Object.assign(pane, panelOverrides);
  pane.submitInputRight = (text, payloadJson) => submitRight(pane, text, payloadJson);
  return { pane, calls, draft, attachments, mainDraft, mainAttachments, binding, control };
}

function submitRight(pane, text, payloadJson) {
  const actions = pane.actions;
  const binding = pane.binding;
  const target = pane.target;
  const snapshot = pane.snapshot;
  if (actions === undefined || binding === undefined || target === undefined || snapshot === undefined ||
    target.id.length === 0 || !pane.shown || !pane.pluginPageVisible || !pane.pluginCompatible ||
    pane.pluginLaunchUrl.length === 0 || !pane.composerPromptAllowed ||
    pane.busy || pane.stopping ||
    snapshot.sessionId !== target.id || snapshot.loading !== false ||
    text.length > TEXT_MAX || text.trim().length === 0 ||
    !actions.composerActionAllowed(target.id, SESSION_PROMPT_ENDPOINT)) {
    return false;
  }
  const payload = decodePayload(payloadJson);
  if (payload === undefined || !wellFormed(pane.draft, pane.attachments)) { return false; }

  // 受理时冻结本会话暂存草稿/附件快照；迟到回执必须比对这份快照，载荷并入项不计入暂存比对。
  const captureDraft = { text: pane.draft.text,
    references: pane.draft.references.map((reference) => ({ ...reference })) };
  const captureFiles = pane.attachments.map((file) => ({ ...file }));
  const sentFiles = mergeFiles(pane.attachments, payload.attachments);
  const sentDraft = {
    text: pane.draft.text,
    references: mergeRefs(pane.draft.references, payload.references)
  };
  if (!wellFormed(sentDraft, sentFiles)) { return false; }

  const generation = pane.generation;
  const id = target.id;
  const alive = () => generation === pane.generation && pane.actions === actions &&
    pane.binding === binding && pane.target?.id === id && pane.shown && pane.pluginPageVisible &&
    pane.pluginCompatible && pane.pluginLaunchUrl.length > 0 &&
    pane.snapshot?.sessionId === id && pane.snapshot?.loading === false && !pane.stopping &&
    sameDraft(pane.draft, captureDraft) &&
    pane.attachments.length === captureFiles.length &&
    pane.attachments.every((file, index) => file.receiptId === captureFiles[index].receiptId) &&
    pane.composerPromptAllowed &&
    actions.composerActionAllowed(id, SESSION_PROMPT_ENDPOINT);

  pane.problem = '';
  actions.run(id, (session) => {
    if (session !== id || !alive()) { return Promise.resolve(''); }
    const serialized = serializePrompt(sentDraft);
    const prompt = serialized.trim().length > 0 ? serialized : text;
    return binding.conversation.send(id, prompt, sentFiles, actions.exportLog,
      (feedbackSession) => actions.feedback(feedbackSession, binding.conversation), false);
  }).then((problem) => {
    const accepted = problem === '';
    const currentActions = pane.actions;
    if (generation !== pane.generation || currentActions === undefined ||
      typeof currentActions.readDraft !== 'function' || typeof currentActions.writeDraft !== 'function' ||
      typeof currentActions.writeAttachments !== 'function' || pane.target?.id !== id || !accepted) { return; }
    // 成功只清本右坞会话：草稿清空、本次已发附件移除；主栏与其他会话不触碰。
    if (sameDraft(currentActions.readDraft(id), sentDraft)) {
      currentActions.writeDraft(id, { text: '', references: [] });
      pane.draft = { text: '', references: [] };
    }
    const sentIds = new Set(sentFiles.map((file) => file.receiptId));
    currentActions.writeAttachments(id, currentActions.readAttachments(id)
      .filter((file) => !sentIds.has(file.receiptId)));
  });
  return true;
}

const flush = async () => { for (let i = 0; i < 6; i++) { await Promise.resolve(); } };

function staticContract() {
  const problems = [];
  if (!PROXY_SOURCE.includes('submitInputRightAction(snapshot: string, text: string, payloadJson?: string): boolean;')) {
    problems.push('dshcompat 右槽提交桥必须保留可选第三参 payloadJson 的签名契约');
  }
  for (const constant of ['INPUT_RIGHT_PAYLOAD_MAX_CHARS', 'INPUT_RIGHT_PAYLOAD_MAX_ATTACHMENTS',
    'INPUT_RIGHT_PAYLOAD_MAX_REFERENCES']) {
    if (!PROXY_SOURCE.includes(constant)) { problems.push(`dshcompat 载荷边界常量 ${constant} 缺失`); }
  }
  if (!SURFACE_SOURCE.includes('private submitInputRightActionFromProxy(snapshot: string, text: string, payloadJson?: string): boolean')) {
    problems.push('表面层右槽提交桥必须透传可选载荷 JSON');
  }
  if (!SURFACE_SOURCE.includes('private rightSubmitPayloadValid(payloadJson?: string): boolean')) {
    problems.push('表面层必须在回调前做载荷外形/长度校验');
  }
  if (!CLIENT_SOURCE.includes('submitInputRightAction(captureJson, text, payloadJson)')) {
    problems.push('插件页面垫片必须透传第三参载荷 JSON');
  }
  if (!DOCK_SOURCE.includes('private submitInputRight(text: string, payloadJson?: string): boolean')) {
    problems.push('右坞面板独立提交必须接受可选载荷 JSON');
  }
  if (!DOCK_SOURCE.includes('decodeRightSubmitPayload') || !DOCK_SOURCE.includes('mergeRightSubmitFiles') ||
    !DOCK_SOURCE.includes('mergeRightSubmitReferences')) {
    problems.push('右坞面板必须解码载荷并合并暂存附件/引用');
  }
  if (!DOCK_SOURCE.includes('binding.conversation.send(id, prompt, sentFiles, actions.exportLog,')) {
    problems.push('右坞独立提交必须把暂存附件并入宿主既有冻结发送链');
  }
  if (!DOCK_SOURCE.includes('currentActions.writeDraft(id, EMPTY_DESKTOP_DRAFT);') ||
    !DOCK_SOURCE.includes('currentActions.writeAttachments(id, currentActions.readAttachments(id)')) {
    problems.push('受理成功后必须只清本右坞会话草稿与已发附件');
  }
  if (!WORKSPACE_SOURCE.includes('onInputRightSubmit: (text: string, payloadJson?: string) => boolean;')) {
    problems.push('主栏右槽提交回调必须透传可选载荷 JSON 第三参');
  }
  if (!WORKSPACE_SOURCE.includes('private sendComposerPayload(text: string, payloadJson?: string): boolean')) {
    problems.push('主栏插件动作发送必须接受可选载荷 JSON');
  }
  if (!WORKSPACE_SOURCE.includes('decodeRightSubmitPayload') ||
    !WORKSPACE_SOURCE.includes('mergeRightSubmitFiles') ||
    !WORKSPACE_SOURCE.includes('mergeRightSubmitReferences')) {
    problems.push('主栏必须解码载荷并合并暂存附件/引用');
  }
  return problems;
}

async function replay() {
  // 1. 准入：暂存附件 + 引用随独立提交发出；成功只清右坞本会话。
  const stagedFiles = [{ receiptId: 'r1', name: 'a.txt', bytes: 12, mediaType: 'text/plain' }];
  const staged = make({
    draftText: '引用正文片段',
    references: [{ start: 0, end: 2, kind: 'quote', label: '引' }],
    attachments: stagedFiles
  });
  assert.equal(staged.pane.submitInputRight('来自右槽'), true, '暂存附件/引用必须允许并入独立提交');
  await flush();
  assert.deepEqual(staged.calls.run, ['dock-1']);
  assert.equal(staged.calls.send.length, 1, '冻结发送链只调用一次');
  const sent = staged.calls.send[0];
  assert.equal(sent.id, 'dock-1');
  assert.equal(sent.prompt, '引用\n\n正文片段');
  assert.deepEqual(sent.files, stagedFiles);
  assert.equal(sent.alternate, false);
  // 成功清场：草稿清空、已发附件移除；主栏草稿/附件原样保留。
  assert.deepEqual(staged.calls.writeDraft, [['dock-1', { text: '', references: [] }]]);
  assert.deepEqual(staged.calls.writeAttachments, [['dock-1', []]]);
  assert.equal(staged.pane.draft.text, '');
  assert.equal(staged.pane.draft.references.length, 0);
  assert.equal(staged.attachments.length, 0);
  assert.deepEqual(staged.mainDraft, { text: '主栏未发草稿', references: [] });
  assert.deepEqual(staged.mainAttachments, [{ receiptId: 'main-a', name: 'main.txt', bytes: 3 }]);
  assert.deepEqual(staged.calls.main, [], '独立提交不得调用主栏发送钩子');

  // 2. 合法整包载荷：动作自带的附件/引用并入本次发送。
  const withPayload = make({
    draftText: 'p', references: [{ start: 0, end: 1, kind: 'quote', label: 'p' }], attachments: []
  });
  const payload = JSON.stringify({
    attachments: [{ receiptId: 'p1', name: 'p.txt', bytes: 7, mediaType: 'text/plain' }],
    references: [{ start: 0, end: 1, kind: 'quote', label: 'p' }]
  });
  assert.equal(withPayload.pane.submitInputRight('来自插件', payload), true, '合法载荷必须被接受');
  await flush();
  const payloadSent = withPayload.calls.send[0];
  assert.deepEqual(payloadSent.files, [{ receiptId: 'p1', name: 'p.txt', bytes: 7, mediaType: 'text/plain' }]);
  assert.equal(payloadSent.prompt, 'p');

  // 3. 旧协议兼容：两参调用（载荷缺省）在干净暂存下仍然成立。
  const legacy = make({ draftText: '纯文本草稿', references: [], attachments: [] });
  assert.equal(legacy.pane.submitInputRight('旧协议文本'), true, '旧两参调用方必须兼容');
  await flush();
  assert.equal(legacy.calls.send[0].prompt, '纯文本草稿');
  assert.deepEqual(legacy.calls.send[0].files, []);

  // 4. 失败/未知结果：草稿与附件全部保留，不写清场。
  const failed = make({
    sendResult: '发送失败',
    draftText: '待发草稿', references: [{ start: 0, end: 1, kind: 'quote', label: 'q' }],
    attachments: [{ receiptId: 'f1', name: 'f.txt', bytes: 5, mediaType: 'text/plain' }]
  });
  assert.equal(failed.pane.submitInputRight('失败路径'), true, '失败路径也要先受理冻结发送链');
  await flush();
  assert.equal(failed.calls.send.length, 1);
  assert.deepEqual(failed.calls.writeDraft, [], '失败不得清空草稿');
  assert.deepEqual(failed.calls.writeAttachments, [], '失败不得移除附件');
  assert.equal(failed.pane.draft.text, '待发草稿');
  assert.equal(failed.pane.draft.references.length, 1);
  assert.equal(failed.attachments.length, 1);

  // 5. 拒发臂：不启动 run、不触发发送链、不读改写草稿/附件、不走主栏钩子。
  const denied = [
    ['隐藏面板', { shown: false }],
    ['隐藏插件页面', { pluginPageVisible: false }],
    ['插件不兼容', { pluginCompatible: false }],
    ['空插件启动地址', { pluginLaunchUrl: '' }],
    ['旧快照会话', { snapshot: { sessionId: 'old-session', loading: false } }],
    ['快照仍在加载', { snapshot: { sessionId: 'dock-1', loading: true } }],
    ['旧目标', { target: { id: 'old-owner' } }],
    ['目标缺失', { target: undefined }],
    ['绑定缺失', { binding: undefined }],
    ['actions 缺失', { actions: undefined }],
    ['提示许可拒绝', { composerPromptAllowed: false }],
    ['会话忙碌', { busy: true }],
    ['会话停止中', { stopping: true }],
    ['端点授权拒绝', { approval: false }],
    ['空白文本', { text: '   ' }],
    ['超限文本', { text: 'x'.repeat(TEXT_MAX + 1) }],
    ['畸形附件回执', { attachments: [{ receiptId: '', name: 'x.txt', bytes: 1 }] }],
    ['畸形引用偏移', { draftText: 'abc', references: [{ start: 0, end: 9, kind: 'quote', label: 'q' }] }],
  ];
  for (const [label, overrides] of denied) {
    const t = make(overrides);
    const text = overrides.text ?? '继续';
    assert.equal(t.pane.submitInputRight(text), false, label + ' 必须拒发');
    await flush();
    assert.equal(t.calls.run.length, 0, label + ' 不得启动 actions.run');
    assert.equal(t.calls.send.length, 0, label + ' 不得触发冻结发送链');
    assert.deepEqual(t.calls.writeDraft, [], label + ' 不得改写草稿');
    assert.deepEqual(t.calls.writeAttachments, [], label + ' 不得改写附件');
    assert.deepEqual(t.calls.main, [], label + ' 不得走主栏发送钩子');
  }

  // 6. 畸形/超限载荷：表面与面板两层都拒发，不动暂存状态。
  const payloadDenied = [
    ['载荷非 JSON', '{not-json'],
    ['载荷超限', `{"pad":"${'x'.repeat(PAYLOAD_MAX_CHARS)}"}`],
    ['附件缺字段', JSON.stringify({ attachments: [{ receiptId: '', name: '', bytes: -1, mediaType: '' }] })],
    ['引用偏移反向', JSON.stringify({ references: [{ start: 5, end: 2, kind: '', label: '' }] })],
    ['附件条数超限', JSON.stringify({ attachments: Array.from({ length: PAYLOAD_MAX_ATTACHMENTS + 1 },
      (_, i) => ({ receiptId: `r${i}`, name: `f${i}.txt`, bytes: 1, mediaType: 'text/plain' })) })],
  ];
  for (const [label, payloadJson] of payloadDenied) {
    const t = make({ draftText: '草稿', references: [], attachments: [] });
    assert.equal(t.pane.submitInputRight('继续', payloadJson), false, label + ' 载荷必须拒发');
    await flush();
    assert.equal(t.calls.run.length, 0, label + ' 不得启动 run');
    assert.equal(t.calls.send.length, 0, label + ' 不得触发发送链');
    assert.deepEqual(t.calls.writeDraft, [], label + ' 不得改动草稿');
    assert.deepEqual(t.calls.writeAttachments, [], label + ' 不得改动附件');
  }

  // 7. 迟到回执：受理后状态一变即作废，stale callback 解析空串且不发送。
  const stale = [
    ['世代改变', (t) => { t.pane.generation++; }],
    ['actions 被替换', (t) => { t.pane.actions = {}; }],
    ['绑定被替换', (t) => { t.pane.binding = { conversation: { send() { t.calls.main.push('replacement'); return Promise.resolve(''); } } }; }],
    ['目标改变', (t) => { t.pane.target = { id: 'old-owner' }; }],
    ['受理后隐藏', (t) => { t.pane.shown = false; }],
    ['受理后页面隐藏', (t) => { t.pane.pluginPageVisible = false; }],
    ['受理后快照会话改变', (t) => { t.pane.snapshot = { sessionId: 'old-session', loading: false }; }],
    ['受理后进入加载', (t) => { t.pane.snapshot = { sessionId: 'dock-1', loading: true }; }],
    ['受理后停止中', (t) => { t.pane.stopping = true; }],
    ['受理后晚到附件', (t) => { t.pane.attachments.push({ receiptId: 'late' }); }],
    ['受理后晚到引用', (t) => { t.pane.draft.references.push({ start: 0, end: 1, kind: 'quote', label: 'q' }); }],
    ['受理后许可撤销', (t) => { t.pane.composerPromptAllowed = false; }],
    ['受理后兼容性撤销', (t) => { t.pane.pluginCompatible = false; }],
    ['受理后端点授权撤销', (t) => { t.control.approval = false; }],
  ];
  for (const [label, mutate] of stale) {
    const t = make();
    const deferred = {};
    t.pane.actions.run = (id, operation) => {
      deferred.operation = operation;
      return new Promise((resolve) => { deferred.resolve = resolve; });
    };
    assert.equal(t.pane.submitInputRight('继续'), true, label + ' 受理前必须通过');
    mutate(t);
    assert.equal(await deferred.operation('dock-1'), '', label + ' 迟到回执必须解析空串');
    deferred.resolve('');
    await flush();
    assert.equal(t.calls.send.length, 0, label + ' 迟到回执不得触发发送链');
    assert.deepEqual(t.calls.main, [], label + ' 不得走主栏钩子');
  }
  const wrongSession = make();
  wrongSession.pane.actions.run = (id, operation) =>
    new Promise((resolve) => resolve(operation('old-session')));
  assert.equal(wrongSession.pane.submitInputRight('继续'), true);
  await flush();
  assert.equal(wrongSession.calls.send.length, 0, '旧会话回执不得发送');
}

function selfTest() {
  let ok = true;
  console.log('--self-test：变异体必须判红 --');
  const baseline = staticContract();
  console.log(`  基线：${baseline.length} 处问题（应为 0）`);
  if (baseline.length !== 0) { ok = false; }

  // 每个变异臂：把对应源码换成变异体，再按契约谓词判缺；谓词不成立即判红。
  const arms = [
    ['去掉表面层载荷校验',
      SURFACE_SOURCE.replace('private rightSubmitPayloadValid(payloadJson?: string): boolean',
        'private rightSubmitPayloadValidDisabled(payloadJson?: string): boolean'),
      (src) => src.includes('private rightSubmitPayloadValid(')],
    ['垫片不透传载荷第三参',
      CLIENT_SOURCE
        .replace('submitInputRightAction(captureJson, text, payloadJson) {',
          'submitInputRightAction(captureJson, text) {')
        .replace('api.submitInputRightAction(captureJson, text, payloadJson)',
          'api.submitInputRightAction(captureJson, text)'),
      (src) => src.includes('submitInputRightAction(captureJson, text, payloadJson)') &&
        src.includes('api.submitInputRightAction(captureJson, text, payloadJson)')],
    ['面板不合并载荷附件',
      DOCK_SOURCE.replace('mergeRightSubmitFiles(this.attachments, payload.attachments)', 'this.attachments'),
      (src) => src.includes('mergeRightSubmitFiles(this.attachments, payload.attachments)')],
    ['面板不清本右坞草稿',
      DOCK_SOURCE.replaceAll('currentActions.writeDraft(id, EMPTY_DESKTOP_DRAFT);', '/* draft kept */'),
      (src) => src.includes('currentActions.writeDraft(id, EMPTY_DESKTOP_DRAFT);')],
    ['面板不移除已发附件',
      DOCK_SOURCE.replaceAll('currentActions.writeAttachments(id, currentActions.readAttachments(id)',
        '/* attachments kept */'),
      (src) => src.includes('currentActions.writeAttachments(id, currentActions.readAttachments(id)')],
    ['主栏回调丢弃载荷第三参',
      WORKSPACE_SOURCE.replace('onInputRightSubmit: (text: string, payloadJson?: string) => boolean;',
        'onInputRightSubmit: (text: string) => boolean;'),
      (src) => src.includes('onInputRightSubmit: (text: string, payloadJson?: string) => boolean;')],
    ['主栏不合并载荷附件',
      WORKSPACE_SOURCE.replace('mergeRightSubmitFiles(staged, payload.attachments)', 'staged'),
      (src) => src.includes('mergeRightSubmitFiles(staged, payload.attachments)')],
  ];
  for (const [label, mutated, present] of arms) {
    const red = present(mutated) === false;
    console.log(`  ${red ? '✅' : '❌'} ${label} ⇒ ${red ? '判红（契约缺失）' : '未判红（门禁没牙）'}`);
    if (!red) { ok = false; }
  }
  return ok;
}

async function main() {
  const problems = staticContract();
  if (problems.length > 0) {
    for (const problem of problems) { console.error(`✗ ${problem}`); }
    process.exit(1);
  }
  await replay();
  console.log('PASS R197/P1.1 右坞独立插件提交：主栏/右坞隔离、回执归属、附件/引用载荷与清场离线回放通过');
}

const invoked = process.argv[2];
if (invoked === '--self-test') {
  const ok = selfTest();
  process.exit(ok ? 0 : 1);
} else {
  await main();
}
