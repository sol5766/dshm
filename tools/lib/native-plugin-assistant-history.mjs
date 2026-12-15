import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

// The shared lane must keep one contiguous stock event window. In particular it
// cannot use the single-message replacement window or its follow suppression.
function useNodeLaneHistory(React, openState, sessionId, firstSeq, hasMore, loadingOlder, loadThrough, nodeStore, laneRead) {
  const lane = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === 'node-lane';
  // Reuse the already bound ChatView selectors. Never subscribe another Session
  // or store transient geometry in React state, including on ordinary pages.
  const open = lane && openState === 'open';
  const owner = React.useMemo(() => open ? { last: '', pending: false, wake: null } : null, [sessionId, open, laneRead]);
  React.useEffect(() => {
    // ChatView has already folded inheritedHistoryFolded into hasMore.
    if (!lane || !open || !hasMore || loadingOlder || !Number.isSafeInteger(firstSeq) || firstSeq <= 0 ||
      typeof sessionId !== 'string' || !sessionId || typeof loadThrough !== 'function') return;
    let timer;
    function earliest(rechecking = false) {
      const api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
      const geometry = globalThis.__DSHM_NATIVE_PLUGIN_NODE_GEOMETRY__;
      if (typeof nodeStore?.get !== 'function') return null;
      if (globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== 'node-lane' ||
        globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ !== sessionId ||
        api?.mode !== 'node-lane' || api.sessionId !== sessionId || typeof api.beforeRowsActive !== 'function' ||
        geometry?.mode !== 'node-lane' || geometry.sessionId !== sessionId ||
        typeof geometry.version !== 'string' || !geometry.version || geometry.version.length > 64 ||
        !Array.isArray(geometry.rects) || geometry.rects.length > 32) return null;
      try { if (api.beforeRowsActive() !== true) return null; } catch (error) { if (rechecking) throw error; return null; }
      const seen = new Set();
      let oldest = null;
      for (const row of geometry.rects) {
        if (typeof row?.key !== 'string' || !row.key.startsWith('13:input-message')) continue;
        if (row.key.length <= 16 || row.key.length > 512 || seen.has(row.key) ||
          !Number.isSafeInteger(row.seq) || row.seq < 0 || !Number.isSafeInteger(row.turn) || row.turn < 0 ||
          !Number.isFinite(row.x) || !Number.isFinite(row.y) || !Number.isFinite(row.maxWidth) ||
          row.maxWidth <= 0 || row.maxWidth > 900 || !Number.isFinite(row.width) || row.width <= 0 ||
          !Number.isFinite(row.height) || row.height <= 0 || typeof row.measureOnly !== 'boolean') return null;
        seen.add(row.key);
        if (Math.abs(row.x) > 32768 || Math.abs(row.y) > 32768 ||
          !Number.isInteger(row.maxWidth) || row.width > row.maxWidth || row.height > 720 ||
          (row.measureOnly && row.height !== 1)) continue;
        // A loaded Context key is already authoritative, even when its requested
        // sequence is wrong. Older pages cannot repair that mismatch.
        try { if (nodeStore.get(row.key) != null) continue; } catch (error) { if (rechecking) throw error; continue; }
        if (row.seq < firstSeq && (!oldest || row.seq < oldest.seq)) oldest = row;
      }
      return oldest && { seq: oldest.seq, identity: JSON.stringify([oldest.key, oldest.turn, oldest.seq, firstSeq]) };
    }
    function wake() {
      clearTimeout(timer);
      const requested = earliest();
      if (!requested) { owner.last = ''; return; }
      if (owner.pending || owner.last === requested.identity) return;
      timer = setTimeout(() => {
        if (owner.wake !== wake || owner.pending || earliest()?.identity !== requested.identity) return;
        owner.last = requested.identity;
        owner.pending = true;
        const settled = () => {
          owner.pending = false;
          owner.wake?.();
        };
        const owns = () => {
          if (earliest(true)?.identity === requested.identity) return true;
          if (owner.last === requested.identity) owner.last = '';
          return false;
        };
        try {
          const result = laneRead ? laneRead(requested.seq, owns) : loadThrough(requested.seq);
          Promise.resolve(result).then(settled, settled);
        }
        catch (_) { settled(); }
      }, 80);
    }
    owner.wake = wake;
    window.addEventListener('dshm-node-before-change', wake);
    wake();
    return () => {
      clearTimeout(timer);
      window.removeEventListener('dshm-node-before-change', wake);
      if (owner.wake === wake) owner.wake = null;
    };
  }, [lane, open, sessionId, firstSeq, hasMore, loadingOlder, loadThrough, owner, nodeStore, laneRead]);
}

export const nativeNodeLaneHistoryHook = '/* DSHM_NATIVE_NODE_LANE_HISTORY */(' +
  useNodeLaneHistory.toString().replace(/\r\n/g, '\n') +
  ')(react,openState,sessionId,firstSeq,hasMore,loadingOlder,loadThrough,nodeStore,__dshmLaneReads.get(loadThrough));';

export const nativeNodeLaneHistoryHookV2 = nativeNodeLaneHistoryHook
  .replaceAll('nodeStore, laneRead', 'nodeStore')
  .replace('[sessionId, open, laneRead]', '[sessionId, open]')
  .replace('function earliest(rechecking = false)', 'function earliest()')
  .replaceAll('catch (error) { if (rechecking) throw error;', 'catch (_) {')
  .replace(/        const owns = \(\) => \{[\s\S]*?\n        \}\n        catch /,
    '        try { Promise.resolve(loadThrough(requested.seq)).then(settled, settled); }\n        catch ')
  .replace('nodeStore,__dshmLaneReads.get(loadThrough)', 'nodeStore');

// Exact first-release hook for upgrading a previously materialized .40 tree.
export const nativeNodeLaneHistoryHookV1 = nativeNodeLaneHistoryHookV2
  .replace('loadThrough, nodeStore)', 'loadThrough)')
  .replace("      if (typeof nodeStore?.get !== 'function') return null;\n", '')
  .replace(/        if \(Math\.abs\(row\.x\) > 32768[\s\S]*?(?=        if \(row\.seq < firstSeq)/, '')
  .replace('loadThrough, owner, nodeStore]', 'loadThrough, owner]')
  .replace('loadThrough,nodeStore);', 'loadThrough);');

// Keep the public one-argument callback unchanged. Only the binding created for
// this ChatView can retrieve its private lane reader; a wrapper or old session
// without that binding keeps the original loadThrough path.
const CHAT_LANE_MARKER = '/* DSHM_NODE_LANE_READER */';
const CHAT_LANE_BINDING = CHAT_LANE_MARKER + '\n' + [
  'const __dshmLaneReads=new WeakMap();',
  'function __dshmBindLaneRead(session){',
  '  const read=seq=>session.loadThrough(seq);',
  '  if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="node-lane"&&typeof session.dshmLaneLoadThrough==="function"){',
  '    __dshmLaneReads.set(read,(seq,owns)=>session.dshmLaneLoadThrough(seq,owns));',
  '  }',
  '  return read;',
  '}', ''
].join('\n');

const CHAT_REGISTER = 'function registerChatNodeRenderers(ctx,performanceUsage){';
const CHAT_CALLBACK = 'loadThrough:seq=>session.loadThrough(seq),loadImage:';
const CHAT_CALLBACK_V3 = 'loadThrough:__dshmBindLaneRead(session),loadImage:';

export function patchNodeLaneHistoryBinding(source) {
  const installed = source.includes(CHAT_LANE_MARKER);
  if (countHits(source, CHAT_REGISTER) !== 1 ||
      countHits(source, CHAT_LANE_MARKER) !== Number(installed) ||
      (installed && countHits(source, CHAT_LANE_BINDING + CHAT_REGISTER) !== 1) ||
      countHits(source, CHAT_CALLBACK) !== Number(!installed) ||
      countHits(source, CHAT_CALLBACK_V3) !== Number(installed)) {
    throw new Error('[pack-core] node-lane reader binding changed');
  }
  return installed ? source : source.replace(CHAT_REGISTER, () => CHAT_LANE_BINDING + CHAT_REGISTER)
    .replace(CHAT_CALLBACK, () => CHAT_CALLBACK_V3);
}

/**
 * 旧消息「原版插件操作」的定点历史读取（mode `assistant-actions`）。
 *
 * 背景：旧消息位于当前已加载窗口之外。原版 `loadThrough(seq)` 走 `consumeOlder()`
 * 的分批翻页，翻到目标之前会不断把新页拼进同一个事件窗口；本垫片只在**可信目标**
 * 上做一次定点读取（`throughSeq = target.seq`），把读到的完整 Turn 一次性装进
 * 这个专用 WebView 的 Chat 事件窗口，随后阻止新 follow append/reset 把远期页与
 * 旧锚做不连续拼接。
 *
 * 只改一份钉住的编译产物
 * `@deepseek-ai/dsh-api-session-controller/lib/client.js`，三处窄锚点：
 *
 *   ① 唯一 `var Session=class{sessionId;remote;options;` 之前插入模块级 helper：
 *      只读全局协议与 Session 自身字段，不注册槽位、不写 Host、不碰 scope /
 *      真实插件 hooks / projections。
 *
 *   ② 唯一 `loadThrough(seq){this.consumeOlder();`：把原方法原样改名为
 *      `dshmAssistantFullHistory(seq){this.consumeOlder();`，并加一层
 *      `loadThrough` wrapper：
 *        · 可信目标且目标是旧消息（`this.baseSeq > seq`）时，走定点读取；
 *        · 其余情况（其它 mode、其它会话、seq 不匹配、会话未 open / 无 hasMore /
 *          正在 loadingOlder / events 缺失 / address 不符）直接调用原方法；
 *        · 内容未命中（缺 start/end/assistant append、seq 不连续或末 seq 不符）、
 *          同步 throw、reject、ok:false、无效 wire event，都在本目标仍 live 时回退
 *          原方法一次；只有 owner 过期（target / generation / events / open 状态变化）
 *          才跳过、不回退；
 *        · 同一 session 实例上的同一目标并发请求共享同一次 page（先查在途请求，
 *          即使启动后置 busy 也共享，不重复发请求）。
 *
 *   ③ 唯一 `acceptEventChange(change){switch(change.type)`：仅在「该 mode + 该可信
 *      目标 + 该代 + 该 events 身份」的保护生效后，忽略真实协议里的
 *      `replace` / `prepend` / `append` / `assistant-stream` 四种后续变更，避免新
 *      离散窗口被拼接或覆盖；其它变更与普通界面完全走原逻辑。
 *
 * 定点读取的真实调用形状：
 *
 *   this.remote.session.page({
 *     address: { kind: 'session', sessionId }, // 只发 this.sessionAddress() 的这两个字段
 *     throughSeq: seq,                          // seq === target.seq 且 safe int
 *     maxMessages: 64,
 *     turnWindow: { minMessages: 1, minTurns: 1 },
 *   }, signal)
 *
 * 返回 `RemoteResult`：`{ ok: true, value: { records, hasMore } }` 或
 * `{ ok: false, error }`。`records` 的每一项只存 `record.event`，事件本身是
 * `{ seq, type, surfaceOp, data: { turn, message: { id } } }`；不兼容扁平 event，
 * 也不兼容 `{ messages }` / `{ events }` 之类的假形状。
 *
 * 读到的 records 必须：
 *   · 每一项 `record.event` 通过编译产物自带的 `assertSessionWireEvent`（返回 void，
 *     非法即抛）；
 *   · `seq` 严格连续，末条 `seq` 精确等于目标 seq；
 *   · 含目标 Turn 的 `turn/start`、`turn/end`（end 的 seq 精确等于目标 seq）；
 *   · 含同一 Turn、同一 `data.message.id` 的真实 `assistant/message` +
 *     `surfaceOp: 'append'`。
 * 全部满足后，才在 `openGeneration`、`events` 身份、全局目标与会话 id 都未变时，
 * 调用原 `this.installWindow(historyEntries(records), hasMore)` 替换窗口。
 * 读取失败、`ok:false`、abort 或无效 wire event 只在本目标仍 live 时回退一次原方法；
 * owner 过期（generation / events / target / open 状态变化）则直接跳过。`installWindow`
 * 自身抛错时不回退、也不拿已装一半的窗口去分页，而是把 rejection 原样抛给 ChatView
 * 失败/重试；保护标记与在途请求都以 Session 实例为 WeakMap 键。
 *
 * 自检（无需 dist / 设备 / 网络）：
 *   node tools/lib/native-plugin-assistant-history.mjs --self-test
 */

const HELPER_MARKER = '/* DSHM_NATIVE_ASSISTANT_HISTORY_HELPER */';
const LOAD_MARKER = '/* DSHM_NATIVE_ASSISTANT_HISTORY_LOAD */';
const ACCEPT_MARKER = '/* DSHM_NATIVE_ASSISTANT_HISTORY_ACCEPT */';

export const nativePluginAssistantHistoryFile =
  'node_modules/@deepseek-ai/dsh-api-session-controller/lib/client.js';

const SESSION_ANCHOR = 'var Session=class{sessionId;remote;options;';
const LOAD_ANCHOR = 'loadThrough(seq){this.consumeOlder();';
const ACCEPT_ANCHOR = 'acceptEventChange(change){switch(change.type)';

const HISTORY_CONFIG_ANCHOR = 'function __dshmNativeAssistantHistoryConfig(){';
const USER_HISTORY_MODES = ['user-before', 'user-images', 'user-content', 'user-text', 'user-text-node', 'user-actions'];
const HISTORY_MODE = 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__';
const HISTORY_CURRENT_MODE_GUARD = 'if(!' +
  JSON.stringify(['assistant-actions', 'action-card', 'assistant-render', ...USER_HISTORY_MODES]) +
  '.includes(' + HISTORY_MODE + '))return null;';
const HISTORY_USER_BEFORE_MODE_GUARD =
  "if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='assistant-actions'&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='action-card'&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='assistant-render'&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='user-before')return null;";
const HISTORY_ASSISTANT_RENDER_MODE_GUARD =
  "if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='assistant-actions'&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='action-card'&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='assistant-render')return null;";
const HISTORY_PREVIOUS_MODE_GUARD =
  "if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='assistant-actions'&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='action-card')return null;";
const HISTORY_LEGACY_MODE_GUARD =
  "if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='assistant-actions')return null;";

// 已部署的四代 guard：上一代在助手族上追加了 user-before，
// 更早一代认 assistant-actions + action-card，最老只认 assistant-actions。
// 升级时只换这一行 guard；helper 内部的 user-before 前缀由独立 marker 补齐。
const HISTORY_CONFIG_PREFIX = `${HISTORY_CONFIG_ANCHOR}\n  `;
const HISTORY_CURRENT_CONFIG = HISTORY_CONFIG_PREFIX + HISTORY_CURRENT_MODE_GUARD;
const HISTORY_USER_BEFORE_CONFIG = HISTORY_CONFIG_PREFIX + HISTORY_USER_BEFORE_MODE_GUARD;
const HISTORY_ASSISTANT_RENDER_CONFIG = HISTORY_CONFIG_PREFIX + HISTORY_ASSISTANT_RENDER_MODE_GUARD;
const HISTORY_PREVIOUS_CONFIG = HISTORY_CONFIG_PREFIX + HISTORY_PREVIOUS_MODE_GUARD;
const HISTORY_LEGACY_CONFIG = HISTORY_CONFIG_PREFIX + HISTORY_LEGACY_MODE_GUARD;

// 原方法改名后，wrapper 必须保持 `loadThrough` 这个对外方法名不变。
const LOAD_WRAPPER = 'loadThrough(seq){'
  + 'const dshm=__dshmNativeAssistantHistoryPlan(this,seq);'
  + 'if(dshm===null)return this.dshmAssistantFullHistory(seq);'
  + 'if(dshm.shared!==void 0)return dshm.shared;'
  + 'return __dshmNativeAssistantHistoryRun(this,dshm)}';
const LOAD_REPLACEMENT = LOAD_MARKER + LOAD_WRAPPER
  + 'dshmAssistantFullHistory(seq){this.consumeOlder();';

// Only the dedicated lane supplies a lease. Joining an in-flight jump from any
// other caller permanently returns it to stock ownership. The stock loop keeps
// its generation checks, error handling and finally block that publishes pages.
const LANE_MARKER = '/* DSHM_NODE_LANE_PAGE_LEASE */';
const LANE_HEADER = LANE_MARKER + '\nconst __dshmLaneLeases=new WeakMap();\n';
const LANE_LOAD = LOAD_MARKER + LOAD_WRAPPER + [
  'dshmLaneLoadThrough(seq,owns){',
  '  if(typeof owns!=="function"||globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=="node-lane"||',
  '    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__!==this.sessionId||',
  '    __dshmNativeAssistantHistoryAddress(this)===null)return this.loadThrough(seq);',
  '  return this.dshmAssistantFullHistory(seq,owns);',
  '}',
  'dshmAssistantFullHistory(seq,laneOwns=undefined){this.consumeOlder();'
].join('\n');
const JOIN_JUMP = 'if(this.jumpPromise!==null){this.jumpTargetSeq=SessionSeq(';
const START_JUMP = 'this.pendingHistory=pending;this.jumpTargetSeq=seq;';
const PAGE_JUMP = 'if(generation!==this.openGeneration)return;const before=pending.beforeSeq;await events.prepend(';
const LANE_EDITS = [
  [SESSION_ANCHOR, LANE_HEADER + SESSION_ANCHOR],
  [LOAD_REPLACEMENT, LANE_LOAD],
  [JOIN_JUMP, JOIN_JUMP.replace('this.jumpTargetSeq=', '__dshmLaneLeases.delete(this.pendingHistory);this.jumpTargetSeq=')],
  [START_JUMP, 'if(typeof laneOwns==="function")__dshmLaneLeases.set(pending,laneOwns);' + START_JUMP],
  [PAGE_JUMP, PAGE_JUMP.replace('const before=', [
    'const checkLane=__dshmLaneLeases.get(pending);',
    'if(checkLane&&pending.pages.length>0){',
    '  let revoked=false;',
    '  try{revoked=checkLane()===false}catch(_){__dshmLaneLeases.delete(pending)}',
    '  if(revoked&&__dshmLaneLeases.get(pending)===checkLane)return;',
    '}',
    'const before='
  ].join('\n'))],
];

function patchLanePageLease(source) {
  const installed = source.includes(LANE_MARKER);
  if (countHits(source, LANE_MARKER) > 1 || countHits(source, LOAD_MARKER) !== 1) {
    throw new Error('[pack-core] duplicate node-lane history marker');
  }
  for (const [plain, guarded] of LANE_EDITS) {
    const hits = countHits(source, installed ? guarded : plain);
    if (hits !== 1 || (!installed && source.includes(guarded)) ||
        (installed && countHits(source, plain) !== Number(guarded.includes(plain)))) {
      throw new Error('[pack-core] node-lane history loop anchor changed: hits=' + hits);
    }
    if (!installed) source = source.replace(plain, () => guarded);
  }
  return source;
}

const ACCEPT_GUARD = 'if(__dshmNativeAssistantHistoryIgnore(this,change))return;';
const ACCEPT_REPLACEMENT = ACCEPT_MARKER + 'acceptEventChange(change){'
  + ACCEPT_GUARD + 'switch(change.type)';

// `user-before` 的完整窗口校验独立于 assistant 校验：连续段里必须有一个
// turn/start，且末条就是目标 user/message。marker 保证新旧补丁都只加一次。
const USER_COMPLETE_MARKER = '/* DSHM_NATIVE_ASSISTANT_HISTORY_USER_COMPLETE */';
const USER_BRANCH_MARKER = '/* DSHM_NATIVE_ASSISTANT_HISTORY_USER_BRANCH */';
const COMPLETE_ANCHOR = 'function __dshmNativeAssistantHistoryComplete(records,plan){';
const COMPLETE_SEQ_ANCHOR = 'if(previous!==plan.seq)return false;';

const USER_COMPLETE_BODY = [
  USER_COMPLETE_MARKER,
  'function __dshmNativeAssistantHistoryUserComplete(records,plan){',
  '  if(records.length===0)return false;',
  '  const last=__dshmNativeAssistantHistoryEvent(records[records.length-1]);',
  '  if(last===null||last.seq!==plan.seq)return false;',
  "  if(last.type!=='user/message'||last.surfaceOp!=='append')return false;",
  "  const lastData=last.data!==null&&typeof last.data==='object'?last.data:null;",
  '  if(lastData===null||lastData.id!==plan.targetMessageId)return false;',
  "  const source=lastData.source!==null&&typeof lastData.source==='object'?lastData.source:null;",
  "  if(source===null||source.kind!=='user')return false;",
  '  if(lastData.turn!==void 0&&lastData.turn!==plan.targetTurn)return false;',
  '  let start=false;',
  '  for(const record of records){',
  '    const event=__dshmNativeAssistantHistoryEvent(record);',
  '    if(event===null)return false;',
  "    const data=event.data!==null&&typeof event.data==='object'?event.data:null;",
  "    if(event.type==='turn/start'&&data!==null&&Number.isSafeInteger(data.turn)",
  '      &&data.turn===plan.targetTurn)start=true;',
  '  }',
  '  return start;',
  '}',
  '',
].join('\n');
const USER_BEFORE_BRANCH = '\n  ' + USER_BRANCH_MARKER
  + "if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==='user-before')"
  + 'return __dshmNativeAssistantHistoryUserComplete(records,plan);';
const USER_BRANCH = '\n  ' + USER_BRANCH_MARKER
  + 'if(' + JSON.stringify(USER_HISTORY_MODES) + '.includes(' + HISTORY_MODE + '))'
  + 'return __dshmNativeAssistantHistoryUserComplete(records,plan);';
const HELPER_BODY = `${HELPER_MARKER}
const __DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT=new WeakMap();
const __DSHM_NATIVE_ASSISTANT_HISTORY_PROTECTED=new WeakMap();
function __dshmNativeAssistantHistoryConfig(){
  ${HISTORY_CURRENT_MODE_GUARD}
  const target=globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
  const sessionId=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
  if(target===null||typeof target!=='object')return null;
  if(typeof sessionId!=='string'||sessionId.length===0)return null;
  if(typeof target.messageId!=='string'||target.messageId.length===0)return null;
  if(!Number.isSafeInteger(target.seq)||target.seq<0)return null;
  if(!Number.isSafeInteger(target.turn)||target.turn<0)return null;
  return {target,sessionId};
}
function __dshmNativeAssistantHistoryAddress(session){
  if(typeof session.sessionAddress!=='function')return null;
  let address=null;
  try{address=session.sessionAddress()}catch(_dshm){return null}
  if(address===null||typeof address!=='object')return null;
  if(address.kind!=='session')return null;
  if(address.sessionId!==session.sessionId)return null;
  return {kind:'session',sessionId:session.sessionId};
}
function __dshmNativeAssistantHistoryPlan(session,seq){
  const config=__dshmNativeAssistantHistoryConfig();
  if(config===null)return null;
  if(session===null||typeof session!=='object')return null;
  if(!Number.isSafeInteger(seq)||seq!==config.target.seq)return null;
  if(session.sessionId!==config.sessionId)return null;
  if(!Number.isSafeInteger(session.baseSeq)||session.baseSeq<=seq)return null;
  if(session.openState!=='open')return null;
  if(session.events===null||session.events===void 0)return null;
  if(session.remote===null||typeof session.remote!=='object')return null;
  if(session.remote.session===null||typeof session.remote.session!=='object')return null;
  if(typeof session.remote.session.page!=='function')return null;
  if(typeof session.installWindow!=='function')return null;
  if(typeof session.dshmAssistantFullHistory!=='function')return null;
  const address=__dshmNativeAssistantHistoryAddress(session);
  if(address===null)return null;
  const existing=__DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT.get(session);
  if(existing!==void 0&&existing.seq===seq
    &&existing.messageId===config.target.messageId
    &&existing.turn===config.target.turn
    &&existing.generation===session.openGeneration
    &&existing.events===session.events)
    return {shared:existing.promise};
  if(session.hasMore!==true||session.loadingOlder===true)return null;
  return {seq,sessionId:session.sessionId,target:config.target,
    targetMessageId:config.target.messageId,targetTurn:config.target.turn,
    generation:session.openGeneration,events:session.events,address};
}
function __dshmNativeAssistantHistoryLive(session,plan){
  if(session===null||typeof session!=='object')return false;
  if(session.sessionId!==plan.sessionId)return false;
  if(session.openGeneration!==plan.generation)return false;
  if(session.events!==plan.events)return false;
  if(session.openState!=='open')return false;
  const config=__dshmNativeAssistantHistoryConfig();
  if(config===null||config.sessionId!==plan.sessionId)return false;
  if(config.target.messageId!==plan.targetMessageId)return false;
  if(config.target.seq!==plan.seq)return false;
  if(config.target.turn!==plan.targetTurn)return false;
  return true;
}
function __dshmNativeAssistantHistoryEvent(record){
  if(record===null||typeof record!=='object')return null;
  const event=record.event;
  return event!==null&&typeof event==='object'?event:null;
}
function __dshmNativeAssistantHistoryPage(result){
  if(result===null||typeof result!=='object')return null;
  if(result.ok!==true)return null;
  const value=result.value;
  if(value===null||typeof value!=='object')return null;
  if(!Array.isArray(value.records))return null;
  if(typeof value.hasMore!=='boolean')return null;
  return {records:value.records,hasMore:value.hasMore};
}
${USER_COMPLETE_BODY}function __dshmNativeAssistantHistoryComplete(records,plan){
  if(records.length===0)return false;
  let previous=null;
  for(const record of records){
    const event=__dshmNativeAssistantHistoryEvent(record);
    if(event===null||!Number.isSafeInteger(event.seq))return false;
    if(previous!==null&&event.seq!==previous+1)return false;
    previous=event.seq;
  }
  if(previous!==plan.seq)return false;${USER_BRANCH}
  let start=false,end=false,message=false;
  for(const record of records){
    const event=__dshmNativeAssistantHistoryEvent(record);
    const data=event.data!==null&&typeof event.data==='object'?event.data:null;
    const turn=data!==null&&Number.isSafeInteger(data.turn)?data.turn:null;
    if(event.type==='turn/start'&&turn===plan.targetTurn)start=true;
    if(event.type==='turn/end'&&turn===plan.targetTurn&&event.seq===plan.seq)end=true;
    const messageData=data!==null&&data.message!==null
      &&typeof data.message==='object'?data.message:null;
    if(event.type==='assistant/message'&&event.surfaceOp==='append'
      &&messageData!==null&&messageData.id===plan.targetMessageId
      &&turn===plan.targetTurn)message=true;
  }
  return start&&end&&message;
}
function __dshmNativeAssistantHistoryProtect(session,plan){
  __DSHM_NATIVE_ASSISTANT_HISTORY_PROTECTED.set(session,{
    generation:session.openGeneration,
    events:session.events,
    messageId:plan.targetMessageId,
    seq:plan.seq,
    turn:plan.targetTurn
  });
}
function __dshmNativeAssistantHistoryIgnore(session,change){
  if(session===null||typeof session!=='object')return false;
  const config=__dshmNativeAssistantHistoryConfig();
  if(config===null||config.sessionId!==session.sessionId)return false;
  const mark=__DSHM_NATIVE_ASSISTANT_HISTORY_PROTECTED.get(session);
  if(mark===void 0)return false;
  if(mark.generation!==session.openGeneration||mark.events!==session.events)return false;
  if(mark.messageId!==config.target.messageId||mark.seq!==config.target.seq
    ||mark.turn!==config.target.turn)return false;
  if(change===null||typeof change!=='object')return false;
  return change.type==='replace'||change.type==='prepend'
    ||change.type==='append'||change.type==='assistant-stream';
}
function __dshmNativeAssistantHistoryRead(session,plan){
  const fallback=()=>__dshmNativeAssistantHistoryLive(session,plan)?'fallback':'skip';
  let signal=void 0;
  try{signal=typeof AbortController==='function'?new AbortController().signal:void 0}
  catch(_dshm){signal=void 0}
  let request;
  try{
    request=session.remote.session.page({
      address:plan.address,
      throughSeq:plan.seq,
      maxMessages:64,
      turnWindow:{minMessages:1,minTurns:1}
    },signal);
  }catch(_dshm){return Promise.resolve(fallback())}
  return Promise.resolve(request).then((result)=>{
    if(!__dshmNativeAssistantHistoryLive(session,plan))return 'skip';
    const page=__dshmNativeAssistantHistoryPage(result);
    if(page===null)return 'fallback';
    try{
      for(const record of page.records){
        const event=__dshmNativeAssistantHistoryEvent(record);
        if(event===null)return 'fallback';
        assertSessionWireEvent(event);
      }
    }catch(_dshm){return 'fallback'}
    if(!__dshmNativeAssistantHistoryComplete(page.records,plan))return 'fallback';
    if(!__dshmNativeAssistantHistoryLive(session,plan))return 'skip';
    session.installWindow(historyEntries(page.records),page.hasMore);
    __dshmNativeAssistantHistoryProtect(session,plan);
    return 'installed';
  },()=>fallback());
}
function __dshmNativeAssistantHistoryRun(session,plan){
  const existing=__DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT.get(session);
  if(existing!==void 0&&existing.seq===plan.seq
    &&existing.messageId===plan.targetMessageId&&existing.turn===plan.targetTurn
    &&existing.generation===plan.generation&&existing.events===plan.events)
    return existing.promise;
  const entry={seq:plan.seq,messageId:plan.targetMessageId,turn:plan.targetTurn,
    generation:plan.generation,events:plan.events,promise:null};
  entry.promise=__dshmNativeAssistantHistoryRead(session,plan).then((action)=>{
    const owned=__DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT.get(session)===entry;
    if(owned)__DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT.delete(session);
    if(action==='fallback'&&owned&&__dshmNativeAssistantHistoryLive(session,plan))
      return session.dshmAssistantFullHistory(plan.seq);
    return void 0;
  },(error)=>{
    if(__DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT.get(session)===entry)
      __DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT.delete(session);
    throw error;
  });
  __DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT.set(session,entry);
  return entry.promise;
}
`;

function countHits(source, anchor) {
  return source.split(anchor).length - 1;
}

// 已打过补丁的产物：只接受「config 头 + 换行 + 两空格 + 当前 guard」这一行，
// 或它的两代旧 guard。当前 guard 已是旧 guard 的超集，不能直接子串计数。
function migrateAssistantHistoryConfig(source) {
  const currentHits = countHits(source, HISTORY_CURRENT_CONFIG);
  if (currentHits === 1) {
    for (const previous of [
      HISTORY_USER_BEFORE_CONFIG,
      HISTORY_ASSISTANT_RENDER_CONFIG,
      HISTORY_PREVIOUS_CONFIG,
      HISTORY_LEGACY_CONFIG,
    ]) {
      if (countHits(source, previous) !== 0) {
        throw new Error(
          '[pack-core] Native plugin assistant history mode guard changed: current and previous both present',
        );
      }
    }
    return source;
  }
  if (currentHits > 1) {
    throw new Error(
      `[pack-core] Native plugin assistant history mode guard changed: current hits=${currentHits}, expected at most 1`,
    );
  }
  for (const [label, previous] of [
    ['user-before', HISTORY_USER_BEFORE_CONFIG],
    ['previous', HISTORY_ASSISTANT_RENDER_CONFIG],
    ['previous', HISTORY_PREVIOUS_CONFIG],
    ['legacy', HISTORY_LEGACY_CONFIG],
  ]) {
    const hits = countHits(source, previous);
    if (hits > 1) {
      throw new Error(
        `[pack-core] Native plugin assistant history mode guard changed: ${label} hits=${hits}, expected at most 1`,
      );
    }
    if (hits !== 1) continue;
    const start = source.indexOf(previous);
    const end = start + previous.length;
    const next = source[end];
    if (next !== '\n' && next !== '\r' && next !== undefined) {
      throw new Error(
        `[pack-core] Native plugin assistant history mode guard changed: ${label} guard is not a whole line`,
      );
    }
    return source.slice(0, start) + HISTORY_CURRENT_CONFIG + source.slice(end);
  }
  throw new Error(
    '[pack-core] Native plugin assistant history mode guard changed: current hits=0, previous hits=0, legacy hits=0',
  );
}

function patchOnce(source, marker, anchor, replacement, label) {
  if (source.includes(marker)) return source;
  const hits = countHits(source, anchor);
  if (hits !== 1) {
    throw new Error(
      `[pack-core] Native plugin assistant history ${label} anchor changed: hits=${hits}, expected 1`,
    );
  }
  return source.replace(anchor, () => replacement);
}

export function nativePluginAssistantHistorySource(source) {
  const upgraded = source.includes(HELPER_MARKER)
    ? migrateAssistantHistoryConfig(source)
    : source;
  const withHelper = patchOnce(
    upgraded,
    HELPER_MARKER,
    SESSION_ANCHOR,
    HELPER_BODY + SESSION_ANCHOR,
    'Session helper',
  );
  const withUserCheck = patchOnce(withHelper, USER_COMPLETE_MARKER, COMPLETE_ANCHOR,
    USER_COMPLETE_BODY + COMPLETE_ANCHOR, 'user-before complete helper');
  const withUserBranch = patchOnce(withUserCheck.replace(USER_BEFORE_BRANCH, () => USER_BRANCH),
    USER_BRANCH_MARKER, COMPLETE_SEQ_ANCHOR, COMPLETE_SEQ_ANCHOR + USER_BRANCH, 'user complete branch');
  if (countHits(withUserBranch, USER_BRANCH_MARKER) !== 1 ||
      countHits(withUserBranch, COMPLETE_SEQ_ANCHOR + USER_BRANCH) !== 1) {
    throw new Error('[pack-core] Native plugin assistant history user branch changed');
  }
  const withLoad = patchOnce(
    withUserBranch,
    LOAD_MARKER,
    LOAD_ANCHOR,
    LOAD_REPLACEMENT,
    'loadThrough',
  );
  const withFollow = patchOnce(
    withLoad,
    ACCEPT_MARKER,
    ACCEPT_ANCHOR,
    ACCEPT_REPLACEMENT,
    'acceptEventChange',
  );
  return patchLanePageLease(withFollow);
}

export function patchNativePluginAssistantHistory(stage, log = () => {}) {
  const file = join(stage, nativePluginAssistantHistoryFile);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native plugin assistant history: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginAssistantHistorySource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin assistant history: targeted old-message window + follow guard');
  return true;
}

// ── 离线自检：真实锚点 + wrapper/guard 行为 + 去重/失效/普通界面 ─────────────
const makeTarget = ({ messageId = 'msg-1', turn = 3, seq = 9 } = {}) => ({
  messageId, turn, seq,
});

const recordsFor = ({ messageId = 'msg-1', turn = 3, seq = 9 } = {}) => [
  { event: { seq: seq - 2, type: 'turn/start', data: { turn } } },
  {
    event: {
      seq: seq - 1,
      type: 'assistant/message',
      surfaceOp: 'append',
      data: { turn, message: { id: messageId, role: 'assistant' } },
    },
  },
  { event: { seq, type: 'turn/end', data: { turn } } },
];
const pageFor = (records, hasMore) => ({ ok: true, value: { records, hasMore } });

const setEnv = (mode, target, sessionId) => {
  globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
  globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = target;
  globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = sessionId;
};

const clearEnv = () => {
  delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  delete globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
  delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
};

function makeSession(page, overrides = {}) {
  const pageCalls = [];
  const installs = [];
  const stocks = [];
  const session = {
    sessionId: 'session-1',
    baseSeq: 100,
    openState: 'open',
    hasMore: true,
    loadingOlder: false,
    openGeneration: 1,
    events: ['live'],
    remote: {
      session: {
        page: (request, signal) => {
          pageCalls.push({ request, signal });
          return page(request);
        },
      },
    },
    sessionAddress: () => ({ kind: 'session', sessionId: 'session-1' }),
    installWindow: (entries, hasMore) => {
      installs.push({ entries, hasMore });
      session.events = ['installed'];
    },
    dshmAssistantFullHistory: function fullHistory(seq) {
      stocks.push(seq);
      return `stock:${seq}`;
    },
    ...overrides,
  };
  return { session, pageCalls, installs, stocks };
}

function makeLoad(runtime) {
  return new Function(
    '__dshmNativeAssistantHistoryPlan',
    '__dshmNativeAssistantHistoryRun',
    `return function ${LOAD_WRAPPER};`,
  )(runtime.plan, runtime.run);
}

async function checkLaneHistory(hook = nativeNodeLaneHistoryHook) {
  const run = new Function('react', 'openState', 'sessionId', 'firstSeq', 'hasMore', 'loadingOlder',
    'loadThrough', 'nodeStore', 'window', 'globalThis', 'setTimeout', 'clearTimeout', '__dshmLaneReads', hook);
  const row = (seq, key = 'u' + seq) => ({ key: '13:input-message' + key, turn: 2, seq,
    x: 0, y: 0, width: 320, height: 1, maxWidth: 320, measureOnly: true });
  function mount({ mode = 'node-lane', firstSeq = 100, session = 'a', open = 'open',
    more = true, busy = false, active = true, rows = [row(55), row(17)], store = new Map(), leased = false } = {}) {
    const api = { mode, sessionId: 'a', beforeRowsActive: () => active };
    const geometry = { sessionId: 'a', mode, version: 'a', rects: rows };
    const env = { __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode,
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'a', __DSHM_NATIVE_PLUGIN_SURFACE__: api,
      __DSHM_NATIVE_PLUGIN_NODE_GEOMETRY__: geometry };
    const reads = [], hooks = [], listeners = new Set(), timers = new Set();
    let cleanup, finish, owns;
    const react = { useMemo(fn) { hooks.push('memo'); return fn(); },
      useEffect(fn) { hooks.push('effect'); cleanup = fn(); } };
    const window = { addEventListener(type, fn) { assert.equal(type, 'dshm-node-before-change'); listeners.add(fn); },
      removeEventListener(type, fn) { listeners.delete(fn); } };
    const load = seq => { reads.push(seq); return new Promise(resolve => { finish = resolve; }); };
    const readers = new WeakMap();
    if (leased) readers.set(load, (seq, check) => { owns = check; return load(seq); });
    run(react, open, session, firstSeq, more, busy, load, store, window, env,
      fn => { timers.add(fn); return fn; }, fn => timers.delete(fn), readers);
    assert.deepEqual(hooks, ['memo', 'effect']);
    return { api, geometry, env, reads, listeners, store, cleanup: () => cleanup?.(), finish: () => finish(),
      owns: () => owns(), notify: () => listeners.forEach(fn => fn()),
      tick() { for (const fn of timers) { timers.delete(fn); fn(); } } };
  }
  for (const mode of [undefined, 'settings', 'user-before', 'user-actions', 'conversation-node']) {
    const rig = mount({ mode: mode ?? '' });
    assert.equal(rig.listeners.size, 0, 'unrelated documents must not subscribe');
    rig.tick();
    assert.deepEqual(rig.reads, []);
  }
  for (const options of [{ firstSeq: 17 }, { firstSeq: null }, { session: 'b' }, { active: false },
    { open: 'closed' }, { more: false }, { busy: true }, { rows: [] }, { rows: [row(9), row(9)] },
    { rows: [{ ...row(9), maxWidth: 0 }] }, { rows: [{ ...row(9), seq: NaN }] },
    { store: null }, { store: {} }, { store: { get() { throw Error('disconnected'); } } },
    { rows: [{ ...row(9), width: 321 }] }, { rows: [{ ...row(9), height: 2 }] },
    { rows: [{ ...row(9), key: '9:tool-callid' }] }]) {
    const rig = mount(options);
    rig.tick();
    assert.deepEqual(rig.reads, []);
  }
  const known = new Map([[row(17).key, { kind: 'user', data: { seq: 200 } }]]);
  const mixed = mount({ store: known });
  mixed.tick();
  assert.deepEqual(mixed.reads, [55], 'stale seq for a loaded key must not suppress a missing older row');
  mixed.cleanup();
  const reconnected = mount();
  reconnected.tick();
  assert.deepEqual(reconnected.reads, [17], 'a new document must not inherit the old window');
  reconnected.cleanup();
  for (const revoke of [r => { r.geometry.rects = []; }, r => { r.geometry.rects[1].turn++; },
    r => { r.api.sessionId = 'b'; }, r => { r.geometry.sessionId = 'b'; },
    r => { r.api.beforeRowsActive = () => false; }, r => { delete r.api.beforeRowsActive; },
    r => { delete r.env.__DSHM_NATIVE_PLUGIN_SURFACE__; }, r => r.store.set(row(17).key, { kind: 'user' }),
    r => r.cleanup()]) {
    const rig = mount();
    revoke(rig);
    rig.tick();
    assert.deepEqual(rig.reads, [], 'withdrawn targets must cancel a delayed history read');
  }
  const rig = mount();
  rig.geometry.rects[1].x++;
  rig.geometry.version = 'b';
  rig.tick();
  assert.deepEqual(rig.reads, [17], 'only the earliest row should request stock paging');
  rig.geometry.rects = [row(7)];
  rig.notify(); rig.tick();
  assert.deepEqual(rig.reads, [17], 'do not overlap an in-flight request');
  rig.finish(); await Promise.resolve(); rig.tick();
  assert.deepEqual(rig.reads, [17, 7]);
  rig.finish(); await Promise.resolve(); rig.notify(); rig.tick();
  assert.deepEqual(rig.reads, [17, 7], 'no repeated reads for unchanged identity or no progress');
  rig.cleanup();
  assert.equal(rig.listeners.size, 0);
  const leased = mount({ leased: true });
  leased.tick();
  leased.geometry.version = 'next';
  leased.geometry.rects[1].y++;
  assert.equal(leased.owns(), true, 'scrolling the same row must not cancel it');
  leased.api.beforeRowsActive = () => { throw Error('transient bridge error'); };
  assert.throws(() => leased.owns(), /transient bridge error/, 'the controller must decide on a thrown check');
  leased.api.beforeRowsActive = () => true;
  leased.geometry.rects = [];
  assert.equal(leased.owns(), false);
  leased.geometry.rects = [row(17)];
  leased.notify();
  leased.finish(); await Promise.resolve(); leased.tick();
  assert.deepEqual(leased.reads, [17, 17], 'rapid re-entry must resume the revoked target');
  leased.cleanup();
}

// Use the same splice points as the packed controller, including the stock
// hand-off for a second caller and publication of the already returned pages.
const LOOP_FIXTURE = SESSION_ANCHOR + LOAD_ANCHOR +
  'if(this.olderRequest!==null)return Promise.resolve();' +
  JOIN_JUMP + 'Math.min(this.jumpTargetSeq,seq));return this.jumpPromise}' +
  'const events=this.events;const pending={beforeSeq:this.baseSeq,hasMore:true,pages:[]};' +
  START_JUMP + 'const generation=this.openGeneration;this.jumpPromise=(async()=>{try{' +
  'while(pending.beforeSeq>this.jumpTargetSeq){' + PAGE_JUMP + '{beforeSeq:before});' +
  'if(this.pendingHistory!==pending||generation!==this.openGeneration||pending.beforeSeq>=before)return}' +
  '}finally{if(this.pendingHistory===pending){this.jumpPromise=null;this.pendingHistory=null;' +
  'if(generation===this.openGeneration)this.prependWindow(pending.pages.reverse().flat())}}})();' +
  'return this.jumpPromise}' + ACCEPT_ANCHOR + '{default:return;}}};';

async function checkPageLease(code) {
  const env = { __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: 'node-lane', __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's' };
  const Session = new Function('globalThis', 'SessionSeq', code + '\nreturn Session;')(env, value => value);
  const links = new Function('globalThis', CHAT_LANE_BINDING +
    'return {bind:__dshmBindLaneRead, readers:__dshmLaneReads};')(env);
  const legacy = links.bind({ loadThrough: seq => seq });
  assert.equal(links.readers.has(legacy), false);
  assert.equal(legacy(5), 5);
  for (const scenario of ['cancel', 'keep', 'joined', 'public', 'subagent', 'reopened', 'throw', 'unknown', 'other']) {
    const session = new Session();
    const pages = [], published = [];
    Object.assign(session, {
      sessionId: scenario === 'other' ? 'elsewhere' : 's', openGeneration: 1, baseSeq: 4,
      olderRequest: null, jumpPromise: null, consumeOlder() {}, prependWindow: rows => published.push(...rows),
      sessionAddress: () => ({ kind: scenario === 'subagent' ? 'subagent' : 'session', sessionId: 's' }),
      events: { async prepend({ beforeSeq }) {
        pages.push(beforeSeq);
        await Promise.resolve();
        const pending = session.pendingHistory;
        pending.pages.push([--pending.beforeSeq]);
        if (scenario === 'reopened') session.openGeneration++;
      } },
    });
    const normal = links.bind(session);
    const lane = links.readers.get(normal);
    assert.equal(typeof lane, 'function');
    const owns = () => {
      if (scenario === 'throw') throw new Error('selector failed');
      return scenario === 'unknown' ? undefined : scenario === 'keep';
    };
    const active = scenario === 'public' ? normal(1, owns) : lane(scenario === 'joined' ? 2 : 1, owns);
    if (scenario === 'joined') assert.equal(normal(1), active);
    await active;
    assert.equal(pages.length, ['cancel', 'reopened'].includes(scenario) ? 1 : 3, scenario);
    assert.deepEqual(published, scenario === 'reopened' ? [] : scenario === 'cancel' ? [3] : [1, 2, 3]);
    assert.equal(session.jumpPromise, null);
  }
}

async function selfTest() {
  const originalBinding = CHAT_REGISTER + '}\nconst links={' + CHAT_CALLBACK + 'null};';
  const bound = patchNodeLaneHistoryBinding(originalBinding);
  assert.equal(patchNodeLaneHistoryBinding(bound), bound);
  for (const token of [CHAT_LANE_MARKER, CHAT_LANE_BINDING, CHAT_REGISTER, CHAT_CALLBACK_V3]) {
    assert.throws(() => patchNodeLaneHistoryBinding(bound.replace(token, '')), /reader binding changed/);
    assert.throws(() => patchNodeLaneHistoryBinding(bound + token), /reader binding changed/);
  }
  assert.throws(() => patchNodeLaneHistoryBinding(originalBinding + CHAT_CALLBACK), /reader binding changed/);
  assert.throws(() => patchNodeLaneHistoryBinding(originalBinding.replace(CHAT_CALLBACK, '')), /reader binding changed/);
  await checkLaneHistory();
  for (const anchor of ["globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === 'node-lane'",
    'api.beforeRowsActive() !== true', 'earliest()?.identity !== requested.identity', 'nodeStore.get(row.key) != null']) {
    const mutant = nativeNodeLaneHistoryHook.replace(anchor, 'false');
    assert.notEqual(mutant, nativeNodeLaneHistoryHook);
    await assert.rejects(checkLaneHistory(mutant));
  }
  const fixture = LOOP_FIXTURE;

  // ── ① 锚点唯一、幂等、fail-loud、原 switch / consumeOlder 逐字保留 ───────
  const patched = nativePluginAssistantHistorySource(fixture);
  assert.notEqual(patched, fixture, 'anchors must be rewritten');
  for (const marker of [HELPER_MARKER, LOAD_MARKER, ACCEPT_MARKER]) {
    assert.equal(patched.split(marker).length - 1, 1, `${marker} must appear exactly once`);
  }
  assert.equal(countHits(patched, LANE_LOAD), 1);
  await checkPageLease(patched);
  let previousController = patched;
  for (const [plain, guarded] of LANE_EDITS) {
    previousController = previousController.replace(guarded, () => plain);
    assert.throws(() => nativePluginAssistantHistorySource(patched.replace(guarded, '')), /node-lane|loadThrough/);
    assert.throws(() => nativePluginAssistantHistorySource(patched + guarded), /node-lane|loadThrough/);
  }
  assert.equal(nativePluginAssistantHistorySource(previousController), patched);
  const unguarded = patched.replace('checkLane()===false', 'false');
  await assert.rejects(checkPageLease(unguarded), /cancel/);
  const shared = patched.replace('__dshmLaneLeases.delete(this.pendingHistory);', '');
  await assert.rejects(checkPageLease(shared), /joined/);
  assert.equal(patched.split('acceptEventChange(change){switch(change.type)').length - 1, 0,
    'the guard must stay before the stock switch');
  assert.equal(patched.split(ACCEPT_GUARD).length - 1, 1,
    'the follow guard must be inserted exactly once');
  assert.ok(patched.indexOf(ACCEPT_GUARD) < patched.indexOf('switch(change.type)'),
    'the follow guard must run before the stock switch');
  assert.equal(nativePluginAssistantHistorySource(patched), patched, 'transform must be idempotent');

  // ── ①b 上一代补丁升级：只把当前 guard 换回 legacy，再跑应逐字复原当前产物 ──
  assert.equal(patched.split(HISTORY_CURRENT_CONFIG).length - 1, 1,
    'a fresh patch must carry the current mode guard once');
  const previousPatch = patched.replace(HISTORY_CURRENT_CONFIG, HISTORY_LEGACY_CONFIG);
  const priorUserPatch = patched.replace(HISTORY_CURRENT_CONFIG, HISTORY_USER_BEFORE_CONFIG)
    .replace(USER_BRANCH, USER_BEFORE_BRANCH);
  assert.equal(nativePluginAssistantHistorySource(priorUserPatch), patched);
  assert.throws(() => nativePluginAssistantHistorySource(priorUserPatch.replace(USER_BEFORE_BRANCH,
    USER_BEFORE_BRANCH.replace('user-before', 'unexpected'))), /user branch changed/);
  assert.notEqual(previousPatch, patched,
    'the synthetic previous patch must actually carry the legacy guard');
  assert.equal(nativePluginAssistantHistorySource(previousPatch), patched,
    'a previous patch with the legacy guard must upgrade to the current patch verbatim');
  assert.throws(
    () => nativePluginAssistantHistorySource(patched.replace(HISTORY_CURRENT_CONFIG, '')),
    /Native plugin assistant history mode guard changed: current hits=0, previous hits=0, legacy hits=0/,
    'a helper without either mode guard must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantHistorySource(patched.replace(
      HISTORY_CURRENT_CONFIG,
      `function __dshmNativeAssistantHistoryConfigX(){\n  ${HISTORY_CURRENT_MODE_GUARD}`,
    )),
    /Native plugin assistant history mode guard changed: current hits=0, previous hits=0, legacy hits=0/,
    'a changed config header must fail loud',
  );

  // ── ①c 已装当前补丁升级：只补 user-before 前缀，逐字复原 ──────────────
  const installedCurrent = patched
    .replace(HISTORY_CURRENT_CONFIG, HISTORY_ASSISTANT_RENDER_CONFIG)
    .replace(USER_COMPLETE_BODY, '')
    .replace(USER_BRANCH, '');
  assert.notEqual(installedCurrent, patched,
    'the synthetic installed patch must drop the user-before prefix');
  assert.equal(nativePluginAssistantHistorySource(installedCurrent), patched,
    'an installed current patch must upgrade to the user-before helper verbatim');
  assert.equal(nativePluginAssistantHistorySource(installedCurrent
    .replace(HISTORY_ASSISTANT_RENDER_CONFIG, HISTORY_LEGACY_CONFIG)), patched,
    'an installed legacy patch must also upgrade to the user-before helper verbatim');

  assert.throws(
    () => nativePluginAssistantHistorySource(`${SESSION_ANCHOR}${LOAD_ANCHOR}}`
      .replace(SESSION_ANCHOR, 'var Session=class{sessionId;remote;opts;')),
    /Session helper anchor changed: hits=0/, 'changed Session anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantHistorySource(`${SESSION_ANCHOR}${SESSION_ANCHOR}${LOAD_ANCHOR}}`),
    /Session helper anchor changed: hits=2/, 'duplicate Session anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantHistorySource(`${SESSION_ANCHOR}${LOAD_ANCHOR}}`
      .replace('this.consumeOlder();', 'this.consumeOlder()')),
    /loadThrough anchor changed: hits=0/, 'changed loadThrough anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantHistorySource(`${SESSION_ANCHOR}${LOAD_ANCHOR}}${LOAD_ANCHOR}}`),
    /loadThrough anchor changed: hits=2/, 'duplicate loadThrough anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantHistorySource(`${SESSION_ANCHOR}${LOAD_ANCHOR}}${ACCEPT_ANCHOR}}`
      .replace('acceptEventChange(change){switch(change.type)', 'acceptEventChange(change){switch(change.kind)')),
    /acceptEventChange anchor changed: hits=0/, 'changed acceptEventChange anchor must fail loud',
  );

  const runtime = new Function(
    'assertSessionWireEvent',
    'historyEntries',
    `${HELPER_BODY}
    return {
      plan:__dshmNativeAssistantHistoryPlan,
      run:__dshmNativeAssistantHistoryRun,
      ignore:__dshmNativeAssistantHistoryIgnore,
      inflight:__DSHM_NATIVE_ASSISTANT_HISTORY_INFLIGHT,
      protected:__DSHM_NATIVE_ASSISTANT_HISTORY_PROTECTED
    };`,
  )((event) => { if (event.bad) throw new Error('bad wire event'); }, (records) => records.slice());
  const load = makeLoad(runtime);
  const target = makeTarget();

  try {
    // ── ② 短命中：seq 不等于目标 → 原方法直达，不发 page ──────────────────
    setEnv('assistant-actions', target, 'session-1');
    const short = makeSession(() => pageFor(recordsFor(), false));
    assert.equal(load.call(short.session, 8), 'stock:8', 'a non-target seq must go straight to stock');
    assert.equal(short.pageCalls.length, 0, 'a non-target seq must not page');
    assert.equal(runtime.plan(short.session, 9.5), null, 'a non-integer seq must be rejected');
    assert.equal(runtime.plan(short.session, Number.MAX_SAFE_INTEGER + 1), null,
      'an unsafe seq must be rejected');

    // ── ③ 旧直达：旧消息 + 精确 page 形状 + 完整 Turn 才 installWindow ────
    const direct = makeSession(() => pageFor(recordsFor(), false));
    const directResult = await load.call(direct.session, 9);
    assert.equal(directResult, undefined, 'a complete targeted read must install silently');
    assert.equal(direct.pageCalls.length, 1, 'exactly one targeted page');
    assert.deepEqual(direct.pageCalls[0].request, {
      address: { kind: 'session', sessionId: 'session-1' },
      throughSeq: 9,
      maxMessages: 64,
      turnWindow: { minMessages: 1, minTurns: 1 },
    }, 'the page request must match the verified Host shape');
    assert.equal(direct.installs.length, 1, 'the targeted window must be installed once');
    assert.equal(direct.installs[0].hasMore, false, 'the page hasMore flag must be forwarded');
    assert.equal(direct.installs[0].entries.length, 3, 'historyEntries must receive every record');
    assert.equal(direct.stocks.length, 0, 'a complete targeted read must not touch stock paging');

    // ── ③b user-before：目标 user/message 通常没有 data.turn，校验独立 ──
    const userTarget = { messageId: 'user-1', turn: 3, seq: 9 };
    const userRecords = () => [
      { event: { seq: 7, type: 'turn/start', data: { turn: 3 } } },
      {
        event: {
          seq: 8, type: 'assistant/message', surfaceOp: 'append',
          data: { turn: 3, message: { id: 'msg-1' } },
        },
      },
      {
        event: {
          seq: 9, type: 'user/message', surfaceOp: 'append',
          data: { id: 'user-1', source: { kind: 'user' } },
        },
      },
    ];
    for (const mode of ['user-actions', 'user-images', 'user-content', 'user-text', 'user-text-node']) {
      setEnv(mode, userTarget, 'session-1');
      const selected = makeSession(() => pageFor(userRecords(), false));
      await load.call(selected.session, 9);
      assert.equal(selected.pageCalls.length, 1, mode + ' must request the targeted history page');
      assert.equal(selected.installs.length, 1, mode + ' must install an exact user window');
      assert.equal(selected.stocks.length, 0, mode + ' must avoid paging through unrelated tool history');
      const stale = makeSession(() => {
        const records = userRecords();
        records.at(-1).event.data.id = 'other';
        return pageFor(records, false);
      });
      await load.call(stale.session, 9);
      assert.equal(stale.installs.length, 0, mode + ' must reject a stale user window');
      assert.equal(stale.stocks.length, 1);
      setEnv(mode, userTarget, 'other');
      const wrongSession = makeSession(() => pageFor(userRecords(), false));
      await load.call(wrongSession.session, 9);
      assert.equal(wrongSession.pageCalls.length, 0, mode + ' must not target a different session');
    }
    setEnv('user-before', userTarget, 'session-1');
    const userDirect = makeSession(() => pageFor(userRecords(), false));
    assert.equal(await load.call(userDirect.session, 9), undefined,
      'a complete user-before read must install silently');
    assert.equal(userDirect.pageCalls.length, 1, 'user-before must issue exactly one targeted page');
    assert.deepEqual(userDirect.pageCalls[0].request, {
      address: { kind: 'session', sessionId: 'session-1' },
      throughSeq: 9,
      maxMessages: 64,
      turnWindow: { minMessages: 1, minTurns: 1 },
    }, 'user-before must use the verified page shape');
    assert.equal(userDirect.installs.length, 1, 'user-before must install once');
    assert.equal(userDirect.stocks.length, 0, 'user-before must not touch stock paging');

    const userNoStart = makeSession(() => pageFor(
      userRecords().filter((record) => record.event.type !== 'turn/start'), true,
    ));
    assert.equal(await load.call(userNoStart.session, 9), 'stock:9',
      'user-before without a turn/start must fall back');
    assert.equal(userNoStart.installs.length, 0,
      'user-before without a turn/start must not install');

    const userWrongSource = makeSession(() => pageFor(userRecords().map((record) => (
      record.event.type === 'user/message'
        ? {
          event: {
            ...record.event,
            data: { ...record.event.data, source: { kind: 'assistant' } },
          },
        }
        : record
    )), true));
    assert.equal(await load.call(userWrongSource.session, 9), 'stock:9',
      'user-before with a non-user source must fall back');
    assert.equal(userWrongSource.installs.length, 0, 'a non-user source must not install');

    const userWrongId = makeSession(() => pageFor(userRecords().map((record) => (
      record.event.type === 'user/message'
        ? {
          event: {
            ...record.event,
            data: { ...record.event.data, id: 'user-2' },
          },
        }
        : record
    )), true));
    assert.equal(await load.call(userWrongId.session, 9), 'stock:9',
      'user-before with a mismatched id must fall back');
    assert.equal(userWrongId.installs.length, 0, 'a mismatched user id must not install');

    const userWrongSurface = makeSession(() => pageFor(userRecords().map((record) => (
      record.event.type === 'user/message'
        ? { event: { ...record.event, surfaceOp: 'replace' } }
        : record
    )), true));
    assert.equal(await load.call(userWrongSurface.session, 9), 'stock:9',
      'user-before with a non-append user message must fall back');
    assert.equal(userWrongSurface.installs.length, 0,
      'a non-append user message must not install');


    const userTurnMatch = makeSession(() => pageFor(userRecords().map((record) => (
      record.event.type === 'user/message'
        ? { event: { ...record.event, data: { ...record.event.data, turn: 3 } } }
        : record
    )), true));
    assert.equal(await load.call(userTurnMatch.session, 9), undefined,
      'user-before must accept a user turn that matches turn/start');
    assert.equal(userTurnMatch.installs.length, 1, 'a matching user turn must install');

    const userTurnMismatch = makeSession(() => pageFor(userRecords().map((record) => (
      record.event.type === 'user/message'
        ? { event: { ...record.event, data: { ...record.event.data, turn: 4 } } }
        : record
    )), true));
    assert.equal(await load.call(userTurnMismatch.session, 9), 'stock:9',
      'user-before with a user turn that misses turn/start must fall back');
    assert.equal(userTurnMismatch.installs.length, 0,
      'a mismatched user turn must not install');

    setEnv('assistant-actions', { messageId: 'msg-1', seq: 9 }, 'session-1');
    const assistantNoTurn = makeSession(() => pageFor(recordsFor(), true));
    assert.equal(load.call(assistantNoTurn.session, 9), 'stock:9',
      'assistant mode must still require target.turn');
    assert.equal(assistantNoTurn.pageCalls.length, 0,
      'assistant mode without target.turn must not page');
    setEnv('assistant-actions', target, 'session-1');

    // ── ④ follow 保护：真实四种变更，且只在本 mode/目标/代/events 上 ──────
    for (const type of ['replace', 'prepend', 'append', 'assistant-stream']) {
      assert.equal(runtime.ignore(direct.session, { type }), true, `${type} must be blocked`);
    }
    assert.equal(runtime.ignore(direct.session, { type: 'patch' }), false, 'other changes must pass');
    setEnv('settings', target, 'session-1');
    assert.equal(runtime.ignore(direct.session, { type: 'append' }), false,
      'ordinary UI must never be protected');
    setEnv('assistant-actions', target, 'session-1');
    direct.session.openGeneration = 2;
    assert.equal(runtime.ignore(direct.session, { type: 'replace' }), false,
      'a generation change must drop protection');
    direct.session.openGeneration = 1;
    setEnv('assistant-actions', makeTarget({ messageId: 'msg-2' }), 'session-1');
    assert.equal(runtime.ignore(direct.session, { type: 'append' }), false,
      'a changed target must drop protection');
    setEnv('assistant-actions', target, 'session-2');
    assert.equal(runtime.ignore(direct.session, { type: 'append' }), false,
      'another session must never be protected');
    setEnv('assistant-actions', target, 'session-1');

    // ── ⑤ 已载普通界面 / 非旧消息 / 未 open：全部 stock，零 page ───────────
    setEnv('settings', target, 'session-1');
    assert.equal(load.call(short.session, 9), 'stock:9', 'ordinary mode must stay stock');
    assert.equal(short.pageCalls.length, 0, 'ordinary mode must not page');
    setEnv('assistant-actions', target, 'session-1');

    const notOlder = makeSession(() => pageFor(recordsFor(), true),
      { baseSeq: 9 });
    assert.equal(load.call(notOlder.session, 9), 'stock:9',
      'a message inside the loaded window must stay stock');
    assert.equal(notOlder.pageCalls.length, 0, 'a non-old message must not page');

    const closed = makeSession(() => pageFor(recordsFor(), true),
      { openState: 'closed' });
    assert.equal(load.call(closed.session, 9), 'stock:9',
      'a closed session must go straight to stock (nothing to fall back from)');

    const paging = makeSession(() => pageFor(recordsFor(), true),
      { loadingOlder: true });
    assert.equal(load.call(paging.session, 9), 'stock:9', 'an in-flight older read must stay stock');

    const exhausted = makeSession(() => pageFor(recordsFor(), true),
      { hasMore: false });
    assert.equal(load.call(exhausted.session, 9), 'stock:9', 'hasMore=false must stay stock');

    const wrongAddress = makeSession(() => pageFor(recordsFor(), true),
      { sessionAddress: () => ({ kind: 'workspace', id: 'session-1' }) });
    assert.equal(load.call(wrongAddress.session, 9), 'stock:9', 'a non-session address must stay stock');

    // ── ⑥ 错目标 / 缺 Turn / 读取失败：live 时回退 stock 一次，owner 过期才 skip ──
    const wrongMessage = makeSession(() => (
      pageFor(recordsFor({ messageId: 'other' }), true)
    ));
    assert.equal(await load.call(wrongMessage.session, 9), 'stock:9',
      'a mismatched assistant message must fall back');
    assert.equal(wrongMessage.pageCalls.length, 1, 'the targeted read must be attempted once');
    assert.equal(wrongMessage.installs.length, 0, 'an incomplete read must not install');
    assert.deepEqual(wrongMessage.stocks, [9], 'fallback must call the stock method once');

    const missingStart = makeSession(() => pageFor(
      recordsFor().filter((record) => record.event.type !== 'turn/start'), true,
    ));
    assert.equal(await load.call(missingStart.session, 9), 'stock:9',
      'a missing turn/start must fall back');
    assert.equal(missingStart.installs.length, 0, 'a missing turn/start must not install');

    const staleLastSeq = makeSession(() => pageFor(recordsFor().map((record) => (
      record.event.type === 'turn/end'
        ? { ...record, event: { ...record.event, seq: 8 } } : record
    )), true));
    assert.equal(await load.call(staleLastSeq.session, 9), 'stock:9',
      'a last seq that misses the target must fall back');
    assert.equal(staleLastSeq.installs.length, 0, 'a wrong last seq must not install');

    const syncThrow = makeSession(() => pageFor(recordsFor(), true), {
      remote: { session: { page: () => { throw new Error('sync'); } } },
    });
    assert.equal(await load.call(syncThrow.session, 9), 'stock:9',
      'a synchronous page throw must fall back while live');
    assert.deepEqual(syncThrow.stocks, [9], 'a synchronous page throw must call stock once');
    assert.equal(syncThrow.installs.length, 0, 'a synchronous page throw must not install');

    const rejected = makeSession(() => Promise.reject(new Error('network')));
    assert.equal(await load.call(rejected.session, 9), 'stock:9',
      'a rejected read must fall back while live');
    assert.deepEqual(rejected.stocks, [9], 'a rejected read must call stock once');

    const failedResult = makeSession(() => ({ ok: false, error: 'boom' }));
    assert.equal(await load.call(failedResult.session, 9), 'stock:9',
      'an ok:false RemoteResult must fall back while live');
    assert.deepEqual(failedResult.stocks, [9], 'an ok:false result must call stock once');
    assert.equal(failedResult.installs.length, 0, 'an ok:false result must not install');

    const flatShape = makeSession(() => recordsFor());
    assert.equal(await load.call(flatShape.session, 9), 'stock:9',
      'a flat array page must fall back');
    assert.deepEqual(flatShape.stocks, [9], 'a flat array page must call stock once');

    const aliasShape = makeSession(() => (
      { ok: true, value: { events: recordsFor(), hasMore: true } }
    ));
    assert.equal(await load.call(aliasShape.session, 9), 'stock:9',
      'an events alias must fall back');
    assert.deepEqual(aliasShape.stocks, [9], 'an events alias must call stock once');
    assert.equal(aliasShape.installs.length, 0, 'an events alias must not install');

    const badHasMore = makeSession(() => (
      { ok: true, value: { records: recordsFor(), hasMore: 'no' } }
    ));
    assert.equal(await load.call(badHasMore.session, 9), 'stock:9',
      'a non-boolean hasMore must fall back');
    assert.deepEqual(badHasMore.stocks, [9], 'a non-boolean hasMore must call stock once');
    assert.equal(badHasMore.installs.length, 0, 'a non-boolean hasMore must not install');

    const badWire = makeSession(() => pageFor(recordsFor().map((record, index) => (
      index === 1 ? { event: { ...record.event, bad: true } } : record
    )), true));
    assert.equal(await load.call(badWire.session, 9), 'stock:9',
      'an assertSessionWireEvent throw must fall back while live');
    assert.deepEqual(badWire.stocks, [9], 'an invalid wire event must call stock once');

    const installThrows = makeSession(() => pageFor(recordsFor(), true), {
      installWindow: () => { throw new Error('install'); },
    });
    let installError = null;
    try {
      await load.call(installThrows.session, 9);
    } catch (error) {
      installError = error;
    }
    assert.equal(installError?.message, 'install',
      'an installWindow throw must reject to ChatView instead of being skipped');
    assert.equal(installThrows.pageCalls.length, 1, 'a failed install must not page again');
    assert.deepEqual(installThrows.stocks, [],
      'a failed install must not page the half-installed window');

    const gap = makeSession(() => pageFor([
      { event: { seq: 6, type: 'turn/start', data: { turn: 3 } } },
      {
        event: {
          seq: 8, type: 'assistant/message', surfaceOp: 'append',
          data: { turn: 3, message: { id: 'msg-1' } },
        },
      },
      { event: { seq: 9, type: 'turn/end', data: { turn: 3 } } },
    ], true));
    assert.equal(await load.call(gap.session, 9), 'stock:9', 'a seq gap must fall back');
    assert.equal(gap.installs.length, 0, 'a seq gap must not install');

    const wrongSurface = makeSession(() => pageFor(recordsFor().map((record) => (
      record.event.type === 'assistant/message'
        ? { event: { ...record.event, surfaceOp: 'replace' } } : record
    )), true));
    assert.equal(await load.call(wrongSurface.session, 9), 'stock:9',
      'a non-append assistant message must fall back');
    assert.equal(wrongSurface.installs.length, 0, 'a non-append message must not install');

    // ── ⑦ 挂载变化：generation / events 变了就不发布、也不无条件 fallback ──
    let releaseGeneration = null;
    const mount = makeSession(() => new Promise((resolve) => { releaseGeneration = resolve; }));
    const mountPromise = load.call(mount.session, 9);
    assert.equal(mount.pageCalls.length, 1, 'the targeted read must start before the change');
    mount.session.openGeneration = 2;
    releaseGeneration(pageFor(recordsFor(), true));
    assert.equal(await mountPromise, undefined, 'a stale generation response must be dropped');
    assert.equal(mount.installs.length, 0, 'a stale generation response must not install');
    assert.equal(mount.stocks.length, 0, 'a generation change must not trigger fallback');

    let releaseEvents = null;
    const events = makeSession(() => new Promise((resolve) => { releaseEvents = resolve; }));
    const eventsPromise = load.call(events.session, 9);
    events.session.events = ['replaced'];
    releaseEvents(pageFor(recordsFor(), true));
    assert.equal(await eventsPromise, undefined, 'a stale events response must be dropped');
    assert.equal(events.installs.length, 0, 'a stale events response must not install');
    assert.equal(events.stocks.length, 0, 'an events change must not trigger fallback');

    setEnv('assistant-actions', target, 'session-1');
    let releaseTarget = null;
    const targetChange = makeSession(() => new Promise((resolve) => { releaseTarget = resolve; }));
    const targetPromise = load.call(targetChange.session, 9);
    setEnv('assistant-actions', makeTarget({ messageId: 'msg-9' }), 'session-1');
    releaseTarget(pageFor(recordsFor(), true));
    assert.equal(await targetPromise, undefined, 'a changed target response must be dropped');
    assert.equal(targetChange.installs.length, 0, 'a changed target must not install');
    assert.equal(targetChange.stocks.length, 0, 'a changed target must not trigger fallback');
    setEnv('assistant-actions', target, 'session-1');

    // ── ⑧ 同一目标并发去重：一次 page、一次 install ────────────────────────
    let releaseDedupe = null;
    const dedupe = makeSession(() => new Promise((resolve) => { releaseDedupe = resolve; }));
    const first = load.call(dedupe.session, 9);
    dedupe.session.loadingOlder = true;
    const second = load.call(dedupe.session, 9);
    assert.equal(second, first, 'a busy session must still share the in-flight request');
    assert.equal(dedupe.pageCalls.length, 1, 'concurrent same-target reads must share one page');
    releaseDedupe(pageFor(recordsFor(), true));
    await Promise.all([first, second]);
    assert.equal(dedupe.pageCalls.length, 1, 'concurrent reads must not page twice');
    assert.equal(dedupe.installs.length, 1, 'concurrent reads must install once');
  } finally {
    clearEnv();
  }

  // ── ⑨ 钉住树在场时只读复核（dist 被 gitignore，缺失即跳过）──────────────
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`,
      nativePluginAssistantHistoryFile);
    if (!existsSync(pinned)) {
      console.log('pinned assistant history: core tree absent (skipped)');
    } else {
      const source = readFileSync(pinned, 'utf8');
      const pinnedPatched = nativePluginAssistantHistorySource(source);
      for (const marker of [HELPER_MARKER, LOAD_MARKER, ACCEPT_MARKER]) {
        assert.equal(pinnedPatched.split(marker).length - 1, 1,
          `pinned assistant history: ${marker} must appear once`);
      }
      assert.equal(nativePluginAssistantHistorySource(pinnedPatched), pinnedPatched,
        'pinned transform must be idempotent');
      console.log('pinned assistant history: anchors unique and transform idempotent');
    }
  }

  console.log('self-test: direct reads, fallback, lane leases, shared callers, re-entry, stale owners and upgrades passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    selfTest().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  } else {
    console.error('usage: node tools/lib/native-plugin-assistant-history.mjs --self-test');
    process.exitCode = 2;
  }
}
