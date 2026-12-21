#!/usr/bin/env node
// R197 离线契约：右坞独立插件提交的目标隔离、草稿/动作/回执归属与附件/引用边界。
//
// 本门禁只做静态锚点核对与离线 VM 回放，不起真实 Host、不读真实会话数据。
// 守住的契约（依据 R171 交接与 docs/PARITY-AND-PLUGIN-GAPS.md P1.1）：
//   ① 右槽独立提交走自己的绑定；受理前校验宿主绑定、目标会话、可见性、许可、忙碌/停止、
//      加载态、草稿版本与 endpoint 授权，任一不一致即拒。
//   ② 迟到回执（stale callback）重验同一组判据；会话不一致返回空串，不调用主栏发送钩子、
//      不清草稿、不附带附件、不读写主栏草稿/附件暂存。
//   ③ 现有插件代理协议只携带右槽控件文本；暂存附件/引用仍归普通原生作曲发送入口。
//      把附件/引用并入插件独立提交是跨模块契约项，本门禁不放开该边界。
//
// 用法：
//   node tools/check-dock-plugin-submit.mjs
//   node tools/check-dock-plugin-submit.mjs --self-test

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (name) => readFileSync(new URL(name, root), 'utf8').replace(/\r\n/g, '\n');
const dockChatPane = read('entry/src/main/ets/desktop/DesktopDockChatPane.ets');
const workspacePage = read('entry/src/main/ets/pages/DesktopWorkspace.ets');
const inputOverlayProxy = read('dshcompat/src/main/ets/InputOverlayProxy.ets');

function methodBodyOf(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return '';
  const open = start + signature.length - 1;
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return '';
}

const SUBMIT_SIGNATURE = 'private submitInputRight(text: string): boolean {';
const VISIBLE_SIGNATURE = 'private panePageVisible(): boolean {';
const WELLFORMED_SIGNATURE = 'private draftSubmissionWellFormed(draft: DesktopComposerDraft, files: DesktopDraftAttachment[]): boolean {';

/** 静态契约核对：返回问题字符串数组。 */
function judgeStatic(dockSource, workspaceSource, proxySource) {
  const problems = [];
  const submit = methodBodyOf(dockSource, SUBMIT_SIGNATURE);
  if (submit.length === 0) problems.push('右槽独立提交方法必须保持可提取');

  for (const token of [
    '!this.shown', '!this.pluginPageVisible', '!this.pluginCompatible',
    '!this.composerPromptAllowed', 'this.busy', 'this.stopping',
    'this.attachments.length > 0', 'this.draft.references.length > 0',
    'snapshot.sessionId !== target.id', 'snapshot.loading !== false',
    'text.length > 4096', 'text.trim().length === 0',
    'actions.composerActionAllowed(target.id, SESSION_PROMPT_ENDPOINT)',
    'binding.conversation.send(id, text, [], actions.exportLog,', 'false);',
  ]) {
    if (!submit.includes(token)) problems.push('右槽独立提交必须保留守卫/绑定：' + token);
  }

  // 主栏发送钩子与主栏草稿/附件暂存 API 不得出现在右槽提交链路里。
  for (const forbidden of [
    'sendComposerPayload', 'readDraft', 'writeDraft', 'readAttachments', 'writeAttachments',
    'pickAttachments', 'dropAttachments', 'pasteAttachments',
  ]) {
    if (submit.includes(forbidden)) problems.push('右槽独立提交不得触碰主栏草稿/附件 API：' + forbidden);
  }

  if (!dockSource.includes('inputRightSubmit: (text: string): boolean => this.submitInputRight(text),')) {
    problems.push('右坞面板桥必须把 Pane 右槽提交路由回坞内会话');
  }
  if (!dockSource.includes('private readonly onInputRightSubmit = (text: string): boolean =>')) {
    problems.push('右坞宿主必须把自己的右槽提交回调交给嵌入面板');
  }
  if (!dockSource.includes('embedded: true,')) {
    problems.push('右坞会话必须保持 embedded 渲染');
  }

  // 工作区不得把右坞右槽提交接到主栏发送钩子上。
  const mountStart = workspaceSource.indexOf('DesktopDockChatPane({');
  const mountEnd = workspaceSource.indexOf('.overlay(this.SessionFeedbackOverlay(tab.id),', mountStart);
  if (mountStart < 0 || mountEnd <= mountStart) {
    problems.push('右坞 chat 挂载段必须保持可提取');
  } else {
    const mount = workspaceSource.slice(mountStart, mountEnd);
    if (mount.includes('onInputRightSubmit')) problems.push('右坞挂载不得复用主栏 onInputRightSubmit');
    if (mount.includes('sendComposerPayload')) problems.push('右坞挂载不得把右槽提交接到 sendComposerPayload');
  }

  // 代理协议只携带快照与文本，不提供附件/引用载荷通道。
  if (!proxySource.includes('submitInputRightAction(snapshot: string, text: string): boolean;')) {
    problems.push('插件代理 submitInputRightAction 必须保持文本载荷签名');
  }
  return problems;
}

function extractMethod(source, signature) {
  const body = methodBodyOf(source, signature);
  assert.ok(body.length > 0, '门禁必须提取方法：' + signature);
  return signature + body + '}';
}

/** 离线回放：主栏/右坞相同草稿、动作、回执的隔离，以及附件/引用边界。 */
async function reproduceIsolation(dockSource) {
  const code = 'class DockPane {\n' + extractMethod(dockSource, SUBMIT_SIGNATURE) + '\n' +
    extractMethod(dockSource, VISIBLE_SIGNATURE) + '\n' +
    extractMethod(dockSource, WELLFORMED_SIGNATURE) + '\n}\nDockPane';
  const DockPane = runInNewContext(stripTypeScriptTypes(code, { mode: 'strip' }), {
    SESSION_PROMPT_ENDPOINT: 'session/prompt',
  }, { timeout: 1000 });
  const flush = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };

  const make = (overrides = {}) => {
    const calls = { allowed: [], run: [], send: [], draft: [], attachments: [], feedback: [], exportLog: [], main: [] };
    const control = { approval: overrides.approval !== false };
    const binding = { conversation: { send(...args) { calls.send.push(args); return Promise.resolve(''); } } };
    const draft = { text: '普通未发草稿保留不碰', references: [] };
    const attachments = [];
    const actions = {
      run(id, operation) {
        calls.run.push(id);
        // 真实 Workspace chatAction 在受理 operation 前同步登记自己的 busySessions。
        pane.busy = true;
        return Promise.resolve().then(() => operation(id));
      },
      composerActionAllowed(id, endpoint) {
        calls.allowed.push([id, endpoint]);
        return control.approval && id === 'dock-1' && endpoint === 'session/prompt';
      },
      exportLog(id) { calls.exportLog.push(id); return Promise.resolve(''); },
      feedback(id, conversation) { calls.feedback.push([id, conversation]); return Promise.resolve(''); },
      readDraft(id) { calls.draft.push(['read', id]); return draft; },
      writeDraft(id, value) { calls.draft.push(['write', id, value]); },
      readAttachments(id) { calls.attachments.push(['read', id]); return attachments; },
      writeAttachments(id, files) { calls.attachments.push(['write', id, files]); },
    };
    const pane = new DockPane();
    Object.assign(pane, {
      actions, binding, target: { id: 'dock-1' }, snapshot: { sessionId: 'dock-1', loading: false },
      shown: true, pluginPageVisible: true, pluginCompatible: true,
      pluginLaunchUrl: 'http://127.0.0.1:19090/', composerPromptAllowed: true, busy: false, stopping: false,
      draft, attachments, generation: 1, problem: '',
      bridge: {
        shown: () => pane.shown, binding: () => pane.binding, target: () => pane.target,
        snapshot: () => pane.snapshot, actions: () => pane.actions,
      },
      sendComposerPayload(text) { calls.main.push(text); return true; },
    }, overrides);
    return { pane, calls, control, binding, actions, draft, attachments };
  };

  // 可见性谓词必须绑定仍挂载的确切目标。
  const visible = make();
  assert.equal(visible.pane.panePageVisible(), true, '可见的确切右坞目标可报可见');
  const hidden = make(); hidden.pane.pluginPageVisible = false;
  assert.equal(hidden.pane.panePageVisible(), false, '隐藏宿主页面必须拒绝面板可见性');
  const hiddenBridge = make(); hiddenBridge.pane.bridge.shown = () => false;
  assert.equal(hiddenBridge.pane.panePageVisible(), false, '隐藏坞页签必须拒绝面板可见性');
  const oldTarget = make(); oldTarget.pane.bridge.target = () => ({ id: 'old-owner' });
  assert.equal(oldTarget.pane.panePageVisible(), false, '旧 owner 目标必须拒绝面板可见性');
  const oldSnapshot = make(); oldSnapshot.pane.bridge.snapshot = () => ({ sessionId: 'old-session' });
  assert.equal(oldSnapshot.pane.panePageVisible(), false, '旧会话快照必须拒绝面板可见性');
  const noBinding = make(); noBinding.pane.binding = undefined;
  assert.equal(noBinding.pane.panePageVisible(), false, '缺少实时绑定必须拒绝面板可见性');

  // 受理路径：同一可见目标、既有许可、纯文本隔离；主栏钩子/草稿/附件暂存一律不碰。
  const ok = make();
  assert.equal(ok.pane.submitInputRight('来自右槽'), true, '干净可见的右坞右槽文本必须受理');
  await flush();
  assert.deepEqual(ok.calls.allowed, [['dock-1', 'session/prompt'], ['dock-1', 'session/prompt']],
    '许可只按确切右坞会话与 prompt endpoint 校验');
  assert.deepEqual(ok.calls.run, ['dock-1']);
  assert.equal(ok.calls.send.length, 1, '坞内原生会话发送绑定必须只调一次');
  const args = ok.calls.send[0];
  assert.equal(args[0], 'dock-1');
  assert.equal(args[1], '来自右槽');
  assert.ok(Array.isArray(args[2]) && args[2].length === 0, '右槽提交不得附带附件');
  assert.equal(args[3], ok.actions.exportLog);
  assert.equal(typeof args[4], 'function');
  assert.equal(args[5], false, '右槽提交必须走固定非 alternate 发送路径');
  assert.equal(await args[4]('dock-1'), '');
  assert.deepEqual(ok.calls.feedback, [['dock-1', ok.binding.conversation]], '回执必须绑定坞内会话');
  assert.equal(ok.pane.draft, ok.draft);
  assert.equal(ok.pane.draft.text, '普通未发草稿保留不碰', '普通草稿文本不得被改动');
  assert.equal(ok.pane.draft.references.length, 0);
  assert.deepEqual(ok.calls.draft, [], '右槽提交不得读写普通草稿暂存');
  assert.deepEqual(ok.calls.attachments, [], '右槽提交不得读写/清空附件暂存');
  assert.deepEqual(ok.calls.main, [], '右槽提交不得调用主栏作曲发送钩子');
  assert.equal(ok.pane.problem, '');

  // 拒发矩阵：任一隔离判据不成立都不得受理，不触发动作、不发送、不改动暂存、不调主栏。
  const denied = [
    ['隐藏坞页签', { shown: false }],
    ['隐藏插件页面', { pluginPageVisible: false }],
    ['插件不兼容', { pluginCompatible: false }],
    ['插件启动 URL 为空', { pluginLaunchUrl: '' }],
    ['旧快照会话', { snapshot: { sessionId: 'old-session', loading: false } }],
    ['快照仍在加载', { snapshot: { sessionId: 'dock-1', loading: true } }],
    ['旧目标', { target: { id: 'old-owner' } }],
    ['缺少目标', { target: undefined }],
    ['缺少绑定', { binding: undefined }],
    ['缺少动作', { actions: undefined }],
    ['prompt 许可禁止', { composerPromptAllowed: false }],
    ['忙碌会话', { busy: true }],
    ['停止中会话', { stopping: true }],
    ['暂存附件', { attachments: [{ receiptId: 'r1', name: 'a.txt', bytes: 1 }] }],
    ['草稿引用', { draft: { text: '普通草稿', references: [{ start: 0, end: 1, kind: 'quote', label: 'q' }] } }],
    ['畸形暂存附件', { attachments: [{ receiptId: '', name: '', bytes: 1 }] }],
    ['越界引用', { draft: { text: '短草稿', references: [{ start: 2, end: 9, kind: 'quote', label: 'q' }] } }],
    ['空白文本', {}, '   '],
    ['超限文本', {}, 'x'.repeat(4097)],
  ];
  for (const [label, overrides, submittedText] of denied) {
    const t = make(overrides);
    const submitted = t.pane.submitInputRight(submittedText ?? '继续');
    assert.equal(submitted, false, label + ' 必须拒绝右坞右槽提交');
    await flush();
    assert.equal(t.calls.run.length, 0, label + ' 不得启动 actions.run');
    assert.equal(t.calls.send.length, 0, label + ' 不得触发坞内发送绑定');
    assert.deepEqual(t.calls.draft, [], label + ' 不得触碰草稿');
    assert.deepEqual(t.calls.attachments, [], label + ' 不得触碰附件');
    assert.deepEqual(t.calls.main, [], label + ' 不得触发主栏发送');
  }

  // 迟到回执：会话不一致即返回空串，不发送、不回写问题。
  const stale = make();
  stale.pane.snapshot = { sessionId: 'old-session', loading: false };
  const op = stale.calls.run.length;
  void stale.pane.submitInputRight('继续');
  await flush();
  assert.equal(stale.calls.send.length, 0, '会话不一致的迟到回执不得发送');
  assert.deepEqual(stale.calls.draft, [], '迟到回执不得触碰草稿');
  assert.deepEqual(stale.calls.attachments, [], '迟到回执不得触碰附件');
  assert.deepEqual(stale.calls.main, [], '迟到回执不得调用主栏发送');
  assert.equal(op, stale.calls.run.length);
}

async function main() {
  const staticProblems = judgeStatic(dockChatPane, workspacePage, inputOverlayProxy);
  if (staticProblems.length > 0) {
    console.error('R197 静态契约不一致（' + staticProblems.length + ' 项）：');
    for (const problem of staticProblems) console.error('  - ' + problem);
    process.exit(1);
  }
  await reproduceIsolation(dockChatPane);
  console.log('PASS R197 右坞独立插件提交：主栏/右坞隔离、回执归属、附件/引用边界离线回放通过');
}

if (process.argv.includes('--self-test')) {
  const staticArms = [
    ['隐藏守卫放宽', dockChatPane.replace(
      'target.id.length === 0 || !this.shown || !this.pluginPageVisible || ', 'target.id.length === 0 || ')],
    ['附件守卫放宽', dockChatPane.replace(
      'this.attachments.length > 0 || this.draft.references.length > 0 ||', 'this.draft.references.length > 0 ||')],
    ['引用守卫放宽', dockChatPane.replace(
      'this.attachments.length > 0 || this.draft.references.length > 0 ||', 'this.attachments.length > 0 ||')],
    ['许可守卫放宽', dockChatPane.replace(
      '!actions.composerActionAllowed(target.id, SESSION_PROMPT_ENDPOINT)) {',
      'true) {')],
    ['主栏路由锚点移除', dockChatPane.replace(
      'inputRightSubmit: (text: string): boolean => this.submitInputRight(text),', '')],
  ];
  for (const [label, mutant] of staticArms) {
    assert.ok(mutant !== dockChatPane, '自检变异锚点未命中：' + label);
    const problems = judgeStatic(mutant, workspacePage, inputOverlayProxy);
    assert.ok(problems.length > 0, '自检：' + label + ' 必须判红（' + problems.join(' | ') + '）');
  }
  const vmArms = [
    ['旧会话快照守卫放宽', dockChatPane.replace(
      'snapshot.sessionId !== target.id || snapshot.loading !== false ||', 'snapshot.loading !== false ||')],
  ];
  for (const [label, mutant] of vmArms) {
    assert.ok(mutant !== dockChatPane, '自检变异锚点未命中：' + label);
    await assert.rejects(() => reproduceIsolation(mutant), '自检：' + label + ' 离线回放必须拒绝');
  }
  console.log('PASS R197 自检：' + staticArms.length + ' 个静态守卫/路由 + ' +
    vmArms.length + ' 个回放守卫变异体均按期望判红');
} else {
  await main();
}
