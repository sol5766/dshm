import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { nativeNodeLaneHistoryHook, nativeNodeLaneHistoryHookV1, nativeNodeLaneHistoryHookV2,
  patchNodeLaneHistoryBinding } from './native-plugin-assistant-history.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 原生助手消息操作面（mode `assistant-actions`）的最小构建垫片。
 *
 * ── 真实链路（不新注册槽位、不重写插件）────────────────────────────────
 *
 *   ChatView
 *     → renderSlot(`conversation.chat.flow`, { entries })
 *       → ChatNodeSeat（data-chat-node-key / data-chat-flow-kind / data-chat-turn）
 *         → stock TurnTailNodeView
 *           → renderSlot(`conversation.chat.assistant-actions`, { messageId })
 *
 * 本文件只改一份钉住的编译产物
 * `@deepseek-ai/dsh-client-ui-chat/lib/client.js`，三处窄锚点：
 *
 *   ① ChatView 前插一枚**模块级纯函数** `__dshmNativeAssistantSelection`：
 *      只读 `locations.getTurn(turn)`、`nodes`、`order`，返回
 *      `{state, entries, needsOlder, firstSeq, lastSeq}`，不调用 React、不写 DOM。
 *      另有两枚纯函数：`__dshmNativeAssistantActionsStatus`（调用伴生侧声明的全局状态
 *      协议）与 `__dshmNativeAssistantActionsError`（把选择结果映射成协议错误串）。
 *
 *   ② ChatView 的 entries 定义处插入**无条件** `useChat`、`useSession`、一次 `useMemo`
 *      与两枚 `useEffect`（Rules of Hooks：hook 调用本身不按模式分支，模式门只在 selector /
 *      回调内部）：
 *        · `useChat` selector 只在 mode 精确为 `assistant-actions`、页面会话 id 与注入会话
 *          逐字相等、目标对象形状合法时返回快照本身（不构造新对象）；其它 mode 返回 null；
 *          纯函数在稳定的 `dshmSnapshot` 上用**无条件** `useMemo` 计算；
 *        · `useSession` selector 同样只在 mode 与注入会话逐字匹配时返回会话对象；
 *          翻页门读会话自身的 `openState` / `hasMore` / `loadingOlder`，
 *          不再依赖推断的 ChatNode `firstSeq`，也不再把 `needsOlder` 当前置条件；
 *        · `entries` 在目标可信时**只给一条** `{kind:'node', key}`，不构建其它 chat 行；
 *        · `turnNavigationItems` 在同一模式清空，并改用模块级常量空数组，
 *          避免长会话每次都派生出新的空值身份；`railItems` 的 `useMemo` **无条件保留**，
 *          仅回调与依赖加 `dshmAssistant!==null` 布尔门，绝不条件式跳过 hook；
 *        · 原版 `loadThrough(seq)` 只在注入会话 `openState==='open'` 且 `hasMore` 为真且
 *          `loadingOlder` 为假时，每 mount 至多调用**一次**；一次调用不等于常数开销；
 *          会话到头仍缺目标、或缺页读取后新快照仍缺 → `assistant-actions-stale`；
 *          历史加载失败 → `assistant-actions-history-failed`（优先）。
 *
 *   ③ stock TurnTailNodeView 的唯一签名锚点先解构标准 props 里的 `sessionId`，
 *      再在 closing 空值守卫**之前**插入单模式分支：仅当页面会话与注入会话逐字相等、
 *      `data.closing.finalNode.messageId` 命中目标时，返回
 *      `<div data-dshm-native-assistant-actions={messageId}
 *        data-dshm-assistant-session-id={sessionId}>
 *        [tail, renderSlot(`conversation.chat.assistant-actions`, { messageId })]</div>`。
 *      `tail` 是 stock 在同一函数里**已经算好**的 `renderSlot('conversation.chat.turnTail', owner)`；
 *      原版 `[data-turn-tail]` 根本来就同时装这两段，只投影动作会让轮次尾部扩展
 *      （`dsh-client-ui-action-cards`、`dsh-client-ui-schedule` 等注册的 turnTail）在原生侧静默缺失，
 *      所以一并放进同一张卡，不重算 owner、不改 stock 语义。
 *      `data-dshm-native-assistant-actions` 是真实目标的正向证据；
 *      `data-dshm-assistant-session-id` 是目标会话的正向证据；slot 内容为空由
 *      伴生侧自行判定（本垫片不伪造 `assistant-actions-empty`）。
 *
 * ── 状态协议 ─────────────────────────────────────────────────────────────
 *
 * 伴生侧（`dshm-native-plugin-surface`）**唯一声明**
 * `globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__(sessionId, messageId, error)`；
 * 本文件只调用，不定义、不注册、不覆盖。`error` 为空串表示「还不是失败结论」；
 * `assistant-actions-stale` / `assistant-actions-history-failed` 由原生侧的失败卡消费。
 *
 * ── 已知限制（不要当成已验证事实）──────────────────────────────────────
 *
 * · 历史翻页的**循环次数 / 总开销**是独立待测项：本文件只保证「会话 open 之后
 *   每 mount 至多一次 `loadThrough(seq)`」，不声称它常数时间完成，也不保证一次就覆盖目标。
 * · 常规模式只多一次 `useChat`、一次 `useSession` 订阅（两个 selector 都立即返回 null）、
 *   一次 `useMemo`（依赖稳定的 `null`）与三个模块级纯函数，
 *   不改任何输出；对性能的影响未在真机量化。
 * · 本文件只清空已核对的 `turnNavigationItems` 与 `railItems`；`turnOutline` 本身
 *   没有逐字锚点，未单独门控。原生页最终只露 `[data-dshm-native-assistant-actions]`
 *   仍需要伴生侧 CSS（另一会话）配合，本垫片不声称已经完成像素级隐藏。
 * · 锚点复核 0.2.3-alpha.3+dshm.28 和 0.3.0-rc.2+dshm.40 的编译产物。ChatView 的函数签名、
 *   entries 行、navigation 行已经核对；TurnTailNodeView 的标准 props 签名与
 *   closing 守卫来自同版本 stock 源码，由 `--self-test` 的 pinned core 分支
 *   对真实唯一锚点复核。锚点不唯一 / 不在所属函数里即 fail-loud，绝不猜。
 *
 * 自检：
 *   node tools/lib/native-plugin-assistant-actions.mjs --self-test
 */

const BT = String.fromCharCode(96); // 编译产物里的模板字符串定界符
const q = (value) => BT + value + BT;

const HELPER_MARKER = '/* DSHM_NATIVE_ASSISTANT_ACTIONS_HELPER */';
const VIEW_MARKER = '/* DSHM_NATIVE_ASSISTANT_ACTIONS_VIEW_HOOK */';
const NAV_MARKER = '/* DSHM_NATIVE_ASSISTANT_ACTIONS_NAV_HOOK */';
const RAIL_MARKER = '/* DSHM_NATIVE_ASSISTANT_ACTIONS_RAIL_HOOK */';
const TAIL_MARKER = '/* DSHM_NATIVE_ASSISTANT_ACTIONS_TAIL_HOOK */';
const TAIL_SESSION_MARKER = '/* DSHM_NATIVE_ASSISTANT_ACTIONS_TAIL_SESSION */';
const FLOW_MARKER = '/* DSHM_NATIVE_ASSISTANT_ACTIONS_FLOW_TAG */';
const USER_BEFORE_MARKER = '/* DSHM_NATIVE_USER_BEFORE */';

export const nativePluginAssistantActionsFile =
  'node_modules/@deepseek-ai/dsh-client-ui-chat/lib/client.js';

// ── ① ChatView 定义：整段签名唯一，插在它前面不改变任何函数体字节 ──────────
const CHATVIEW_ANCHOR = 'function ChatView({useSession,useChat,useConversation,useSessions,renderSlot,sessionId,'
  + 'openFile,openExternalLink,resolveFilePath,useContextMenu,loadOlder,consumeOlder,loadThrough,'
  + 'loadImage,inspectCall,inspectRequest,chatScroll,forkAt,usePresentation,useProjection,'
  + 'useInteractionIds,dispatchInteraction,t,fileDrag}){';

// ── ② entries 行：order / groupedEntries / entries 三句必须首尾相接 ────────
const ENTRIES_HEAD = 'const order=useChat(s=>s.order);'
  + `const groupedEntries=useConversation(snapshot=>snapshot.views.grouped(${q('chat')})?.entries);`
  + 'const entries=(0,react.useMemo)(()=>groupedEntries??order.map(key=>({kind:'
  + q('node') + ',key})),[groupedEntries,order]);';

// ── ② navigation 行：只改这一句，其它导航/轨道代码不动 ─────────────────────
const NAV_ANCHOR = 'const turnNavigationItems=useChat(s=>s.navigation.items());';

// ── ② rail 行：useMemo 无条件保留，仅回调与依赖加同一布尔门 ────────────────
const RAIL_ANCHOR = 'const railItems=(0,react.useMemo)('
  + '()=>mergeTurnRailItems(turnNavigationItems,turnOutline),[turnNavigationItems,turnOutline]);';
const RAIL_PATCHED = RAIL_MARKER
  + 'const railItems=(0,react.useMemo)('
  + '()=>dshmAssistant!==null?[]:mergeTurnRailItems(turnNavigationItems,turnOutline),'
  + '[turnNavigationItems,turnOutline,dshmAssistant!==null]);';

// rc.2 hides inherited outline rows when history is folded. Keep the upstream
// callback and its dependencies intact for every non-assistant view.
const FOLDED_RAIL_ANCHOR = 'const railItems=(0,react.useMemo)('
  + '()=>mergeTurnRailItems(turnNavigationItems,inheritedFolded?void 0:turnOutline),'
  + '[turnNavigationItems,turnOutline,inheritedFolded]);';
const FOLDED_RAIL_PATCHED = RAIL_MARKER + FOLDED_RAIL_ANCHOR
  .replace('()=>', '()=>dshmAssistant!==null?[]:')
  .replace(']);', ',dshmAssistant!==null]);');

function patchRail(source) {
  const patched = source.includes(RAIL_MARKER);
  const variants = [[RAIL_ANCHOR, RAIL_PATCHED], [FOLDED_RAIL_ANCHOR, FOLDED_RAIL_PATCHED]];
  const hits = variants.flat().reduce((total, text) => total + countHits(source, text), 0);
  if (hits !== 1 || countHits(source, RAIL_MARKER) > 1) {
    throw new Error('[pack-core] Native plugin assistant-actions ChatView rail anchor changed: hits=' + hits + ', expected 1');
  }
  const match = variants.find(pair => source.includes(pair[patched ? 1 : 0]));
  if (!match) throw new Error('[pack-core] ChatView rail marker does not match a reviewed patch');
  return patchOnce(source, RAIL_MARKER, match[0], match[1], 'ChatView rail', 'ChatView');
}

// ── ③ TurnTailNodeView 唯一签名：把标准 props 里的 sessionId 解构出来 ──────
const TURNTAIL_PROPS = '{node,openFile,forkAt,renderSlot,t,useAccess,useChat,usePerformanceUsage}';
const TURNTAIL_SIGNATURE_ANCHOR = `function TurnTailNodeView(${TURNTAIL_PROPS}){`;
const TURNTAIL_SESSION_PATCHED = TAIL_SESSION_MARKER
  + 'function TurnTailNodeView({node,openFile,forkAt,renderSlot,t,useAccess,useChat,usePerformanceUsage,sessionId}){';

// ── ③ TurnTailNodeView 的 closing 空值守卫：插在它之前 = 所有 hook 之后 ────
const TURNTAIL_GUARD_ANCHOR = 'if(closing===null)return tail===null?null:';

// ── 纯函数（模块级、无 React、无 DOM）──────────────────────────────────────
// 当前选择器：第三种参数 `mode` 只由调用方传入；旧模式传 null/undefined 时逐字保持
// 「唯一 tail → 单条 tail entry」的原行为。
const SELECTION_BODY_V3 = 'function __dshmNativeAssistantSelection(snapshot,target,mode){'
  + 'const result={state:' + q('pending') + ',target,entries:[],needsOlder:false,'
  + 'firstSeq:void 0,lastSeq:void 0,valid:false,reason:' + q('') + '};'
  + 'if(!target||typeof target!==' + q('object') + ')return result;'
  + 'if(typeof target.messageId!==' + q('string') + '||target.messageId.length===0'
  + '||typeof target.turn!==' + q('number') + '||target.turn<0||Math.floor(target.turn)!==target.turn'
  + '||typeof target.seq!==' + q('number') + '||target.seq<0||Math.floor(target.seq)!==target.seq)return result;'
  + 'if(!snapshot||!snapshot.locations||typeof snapshot.locations.getTurn!==' + q('function') + ')return result;'
  + 'if(!snapshot.nodes||typeof snapshot.nodes.get!==' + q('function') + ')return result;'
  + 'result.valid=true;'
  + 'let keys;'
  + 'try{keys=snapshot.locations.getTurn(target.turn)}catch(_dshm){return result}'
  + 'const order=Array.isArray(snapshot.order)?snapshot.order:[];'
  + 'const firstNode=order.length>0?snapshot.nodes.get(order[0]):void 0;'
  + 'const lastNode=order.length>0?snapshot.nodes.get(order[order.length-1]):void 0;'
  + 'if(firstNode&&typeof firstNode.anchorSeq===' + q('number') + ')result.firstSeq=firstNode.anchorSeq;'
  + 'if(lastNode&&typeof lastNode.anchorSeq===' + q('number') + ')result.lastSeq=lastNode.anchorSeq;'
  + 'if(!Array.isArray(keys))return result;'
  + 'const tails=[];'
  + 'for(const key of keys){const node=snapshot.nodes.get(key);'
  + 'if(node&&node.kind===' + q('turn-tail') + ')tails.push([key,node])}'
  + 'if(tails.length>1)return{...result,state:' + q('stale') + ',reason:' + q('tail') + '};'
  + 'if(tails.length===1){'
  + 'const tailKey=tails[0][0];const node=tails[0][1];const data=node.data??{};'
  + 'const closing=data.closing??null;const finalNode=closing===null?void 0:closing.finalNode;'
  + 'const nodeSeq=typeof data.seq===' + q('number') + '?data.seq:void 0;'
  + 'const endSeq=finalNode&&typeof finalNode.seq===' + q('number') + '?finalNode.seq:void 0;'
  + 'if(finalNode&&finalNode.messageId===target.messageId'
  + '&&(nodeSeq===target.seq||endSeq===target.seq)){'
  + 'if(mode===' + q('assistant-render') + '){'
  + 'let assistantKey=null;let matches=0;'
  + 'for(const key of keys){const candidate=snapshot.nodes.get(key);'
  + 'if(!candidate||candidate.kind!==' + q('assistant-step') + ')continue;'
  + 'const candidateData=candidate.data;'
  + 'if(!candidateData||typeof candidateData!==' + q('object') + ')continue;'
  + 'if(candidateData.status!==' + q('settled') + ')continue;'
  + 'const final=candidateData.finalNode;'
  + 'if(!final||typeof final!==' + q('object') + ')continue;'
  + 'if(final.messageId!==target.messageId)continue;'
  + 'if(endSeq===void 0||final.seq!==endSeq)continue;'
  + 'assistantKey=key;matches++}'
  + 'if(matches!==1)return{...result,state:' + q('stale') + ',reason:' + q('assistant') + '};'
  + 'return{...result,state:' + q('ok') + ',entries:[{kind:' + q('node') + ',key:assistantKey,'
  + 'groupPart:' + q('response') + '}],tailKey,assistantKey}'
  + '}'
  + 'return{...result,state:' + q('ok') + ',entries:[{kind:' + q('node') + ',key:tailKey}],tailKey}'
  + '}'
  + 'return{...result,state:' + q('stale') + ',reason:' + q('tail') + '};'
  + '}'
  + 'if(result.firstSeq!==void 0&&target.seq<result.firstSeq)'
  + 'return{...result,state:' + q('pending') + ',needsOlder:true};'
  + 'if(result.firstSeq!==void 0&&result.lastSeq!==void 0'
  + '&&target.seq>=result.firstSeq&&target.seq<=result.lastSeq)'
  + 'return{...result,state:' + q('stale') + ',reason:' + q('window') + '};'
  + 'return result;'
  + '}';

// 上一代（V2）选择器：没有 assistant-render 分支，也没有第三参数。
const SELECTION_BODY_V2 = 'function __dshmNativeAssistantSelection(snapshot,target){'
  + 'const result={state:' + q('pending') + ',target,entries:[],needsOlder:false,'
  + 'firstSeq:void 0,lastSeq:void 0,valid:false,reason:' + q('') + '};'
  + 'if(!target||typeof target!==' + q('object') + ')return result;'
  + 'if(typeof target.messageId!==' + q('string') + '||target.messageId.length===0'
  + '||typeof target.turn!==' + q('number') + '||target.turn<0||Math.floor(target.turn)!==target.turn'
  + '||typeof target.seq!==' + q('number') + '||target.seq<0||Math.floor(target.seq)!==target.seq)return result;'
  + 'if(!snapshot||!snapshot.locations||typeof snapshot.locations.getTurn!==' + q('function') + ')return result;'
  + 'if(!snapshot.nodes||typeof snapshot.nodes.get!==' + q('function') + ')return result;'
  + 'result.valid=true;'
  + 'let keys;'
  + 'try{keys=snapshot.locations.getTurn(target.turn)}catch(_dshm){return result}'
  + 'const order=Array.isArray(snapshot.order)?snapshot.order:[];'
  + 'const firstNode=order.length>0?snapshot.nodes.get(order[0]):void 0;'
  + 'const lastNode=order.length>0?snapshot.nodes.get(order[order.length-1]):void 0;'
  + 'if(firstNode&&typeof firstNode.anchorSeq===' + q('number') + ')result.firstSeq=firstNode.anchorSeq;'
  + 'if(lastNode&&typeof lastNode.anchorSeq===' + q('number') + ')result.lastSeq=lastNode.anchorSeq;'
  + 'if(!Array.isArray(keys))return result;'
  + 'const tails=[];'
  + 'for(const key of keys){const node=snapshot.nodes.get(key);'
  + 'if(node&&node.kind===' + q('turn-tail') + ')tails.push([key,node])}'
  + 'if(tails.length>1)return{...result,state:' + q('stale') + ',reason:' + q('tail') + '};'
  + 'if(tails.length===1){'
  + 'const tailKey=tails[0][0];const node=tails[0][1];const data=node.data??{};'
  + 'const closing=data.closing??null;const finalNode=closing===null?void 0:closing.finalNode;'
  + 'const nodeSeq=typeof data.seq===' + q('number') + '?data.seq:void 0;'
  + 'const endSeq=finalNode&&typeof finalNode.seq===' + q('number') + '?finalNode.seq:void 0;'
  + 'if(finalNode&&finalNode.messageId===target.messageId'
  + '&&(nodeSeq===target.seq||endSeq===target.seq))'
  + 'return{...result,state:' + q('ok') + ',entries:[{kind:' + q('node') + ',key:tailKey}],tailKey};'
  + 'return{...result,state:' + q('stale') + ',reason:' + q('tail') + '};'
  + '}'
  + 'if(result.firstSeq!==void 0&&target.seq<result.firstSeq)'
  + 'return{...result,state:' + q('pending') + ',needsOlder:true};'
  + 'if(result.firstSeq!==void 0&&result.lastSeq!==void 0'
  + '&&target.seq>=result.firstSeq&&target.seq<=result.lastSeq)'
  + 'return{...result,state:' + q('stale') + ',reason:' + q('window') + '};'
  + 'return result;'
  + '}';

const STATUS_BODY = 'function __dshmNativeAssistantActionsStatus(sessionId,messageId,error){'
  + 'try{const report=globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__;'
  + 'if(typeof report===' + q('function') + ')report(sessionId,messageId,error)}catch(_dshm){}}';

const ERROR_BODY = 'function __dshmNativeAssistantActionsError(selection,history,confirmed){'
  + 'if(!selection||selection.valid!==true)return' + q('') + ';'
  + 'if(history&&history.failed===true)return' + q('assistant-actions-history-failed') + ';'
  + 'if(selection.reason===' + q('tail') + '||selection.reason===' + q('assistant') + ')'
  + 'return' + q('assistant-actions-stale') + ';'
  + 'if(confirmed!==true)return' + q('') + ';'
  + 'if(selection.state!==' + q('ok') + ')return' + q('assistant-actions-stale') + ';'
  + 'return' + q('') + ';'
  + '}';

// 上一代（V2）错误映射：只有 tail 立即判 stale。
const ERROR_BODY_V2 = 'function __dshmNativeAssistantActionsError(selection,history,confirmed){'
  + 'if(!selection||selection.valid!==true)return' + q('') + ';'
  + 'if(history&&history.failed===true)return' + q('assistant-actions-history-failed') + ';'
  + 'if(selection.reason===' + q('tail') + ')return' + q('assistant-actions-stale') + ';'
  + 'if(confirmed!==true)return' + q('') + ';'
  + 'if(selection.state!==' + q('ok') + ')return' + q('assistant-actions-stale') + ';'
  + 'return' + q('') + ';'
  + '}';

const MODE_BODY_V3 = 'function __dshmNativeAssistantSurfaceMode(){'
  + 'const mode=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;'
  + 'return mode===' + q('assistant-actions') + '||mode===' + q('action-card')
  + '||mode===' + q('assistant-render') + '?mode:null}';

const MODE_BODY = MODE_BODY_V3.replace('?mode:null}', "||mode==='user-before'?mode:null}");
// 用户节点子槽族（user-images / user-content / user-text / user-text-node）：
// 与 user-before 同一套选择器 / 会话 / 状态协议，只多认四个槽面模式。
const MODE_BODY_USER_SLOTS = MODE_BODY.replace('?mode:null}',
  "||mode==='user-images'||mode==='user-content'||mode==='user-text'||mode==='user-text-node'?mode:null}");

/**
 * 用户消息内容拆分（与 stock `MessageItem.tsx contentParts` 同规则）：
 * 文本块拼成 text，image / file 附件按原顺序留下，其余原样进 extraBlocks。
 * 只在页面侧用于把原文交给原版 Factory / Slot，不重画任何控件。
 */
const USER_PARTS_BODY = 'function __dshmNativeUserParts(content){'
  + 'const text=[];const attachments=[];const extraBlocks=[];'
  + 'if(!Array.isArray(content))return{text:' + q('') + ',attachments,extraBlocks};'
  + 'for(const block of content){'
  + 'if(block&&block.type===' + q('text') + '&&typeof block.text===' + q('string') + ')text.push(block.text);'
  + 'else if(block&&block.type===' + q('image') + '&&block.attachment!==void 0)'
  + 'attachments.push({type:' + q('image') + ',image:{attachment:block.attachment}});'
  + 'else if(block&&block.type===' + q('file') + '&&block.attachment!==void 0)'
  + 'attachments.push({type:' + q('file') + ',file:block.attachment});'
  + 'else extraBlocks.push(block)}'
  + 'return{text:text.join(' + q('') + '),attachments,extraBlocks}}';

/** 用户文本 facts（与 stock `UserStyleBubble` 同源）：只带确实存在的会话引用与技能名。 */
const USER_FACTS_BODY = 'function __dshmNativeUserFacts(data){'
  + 'const facts={};'
  + 'if(data&&Array.isArray(data.referenceLabels))facts.sessionLabels=data.referenceLabels;'
  + 'if(data&&Array.isArray(data.skillNames))facts.skillNames=data.skillNames;'
  + 'return facts}';

const USER_SELECTION = `if(mode==='user-before'||mode==='user-images'||mode==='user-content'||mode==='user-text'||mode==='user-text-node'){
  let userKey=null;
  for(const key of keys){
    const node=snapshot.nodes.get(key);
    if(node?.kind!=='user'||node.data?.messageId!==target.messageId||node.data?.seq!==target.seq)continue;
    if(userKey!==null)return{...result,state:'stale',reason:'user'};
    userKey=key;
  }
  if(userKey!==null)return{...result,state:'ok',entries:[{kind:'node',key:userKey}]};
}else{`;
const SELECTION_BODY = SELECTION_BODY_V3
  .replace('const tails=[];', () => USER_SELECTION + 'const tails=[];')
  .replace('if(result.firstSeq!==void 0&&target.seq<result.firstSeq)',
    '}if(result.firstSeq!==void 0&&target.seq<result.firstSeq)');
// 上一代（user-before-only）选择器：已部署 helper 的整段升级基线。
const USER_SELECTION_V4 = USER_SELECTION.replace(
  "mode==='user-before'||mode==='user-images'||mode==='user-content'||mode==='user-text'||mode==='user-text-node'",
  "mode==='user-before'");
const SELECTION_BODY_V4 = SELECTION_BODY.replace(USER_SELECTION, () => USER_SELECTION_V4);

// 上一代（V2）模式 helper：assistant-actions + action-card。
const MODE_BODY_V2 = 'function __dshmNativeAssistantSurfaceMode(){'
  + 'const mode=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;'
  + 'return mode===' + q('assistant-actions') + '||mode===' + q('action-card') + '?mode:null}';

const EMPTY_NAV_BODY = 'const __DSHM_NATIVE_ASSISTANT_EMPTY_NAV=[];';
const HELPER_V5 = HELPER_MARKER + MODE_BODY_USER_SLOTS + SELECTION_BODY
  + USER_PARTS_BODY + USER_FACTS_BODY + STATUS_BODY + ERROR_BODY + EMPTY_NAV_BODY;
// 上一代（user-before-only）helper：已部署树整段升级到子槽族版本。
const HELPER_BLOCK = HELPER_V5.replaceAll("||mode==='user-text-node'", "||mode==='user-text-node'||mode==='user-actions'");
const HELPER_V4 = HELPER_MARKER + MODE_BODY + SELECTION_BODY_V4 + STATUS_BODY + ERROR_BODY + EMPTY_NAV_BODY;
const HELPER_V3 = HELPER_MARKER + MODE_BODY_V3 + SELECTION_BODY_V3 + STATUS_BODY + ERROR_BODY + EMPTY_NAV_BODY;
// 已部署的上一代 helper（assistant-actions + action-card）与更老的 assistant-actions-only。
const HELPER_V2 = HELPER_MARKER + MODE_BODY_V2 + SELECTION_BODY_V2
  + STATUS_BODY + ERROR_BODY_V2 + EMPTY_NAV_BODY;
const HELPER_V1 = HELPER_MARKER + SELECTION_BODY_V2 + STATUS_BODY + ERROR_BODY_V2 + EMPTY_NAV_BODY;
const SURFACE_MODE_GLOBAL = 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__';
const VIEW_MODE_CHECK = 'if(__dshmNativeAssistantSurfaceMode()===null)return null;';
const LEGACY_VIEW_MODE_CHECK = 'if(' + SURFACE_MODE_GLOBAL + '!==' + q('assistant-actions') + ')return null;';

// 无条件 hook：模式门只在 selector / 回调内部；两个 effect 只依赖本组件已有变量。
// 上一代（V2）VIEW_HOOK：选择器只有两个参数，模式门走 helper。
const VIEW_HOOK_V2 = VIEW_MARKER
  + 'const dshmSnapshot=useChat(snapshot=>{'
  + 'if(__dshmNativeAssistantSurfaceMode()===null)return null;'
  + 'const target=globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;'
  + 'if(!target||typeof target!==' + q('object') + ')return null;'
  + 'if(typeof sessionId!==' + q('string') + '||sessionId.length===0'
  + '||sessionId!==globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__)return null;'
  + 'return snapshot});'
  + 'const dshmSession=useSession(s=>{'
  + 'if(__dshmNativeAssistantSurfaceMode()===null)return null;'
  + 'if(typeof sessionId!==' + q('string') + '||sessionId.length===0'
  + '||sessionId!==globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__)return null;'
  + 'return s});'
  + 'const dshmAssistant=(0,react.useMemo)('
  + '()=>dshmSnapshot===null?null:__dshmNativeAssistantSelection(dshmSnapshot,'
  + 'globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__),'
  + '[dshmSnapshot]);'
  + 'const dshmHistory=(0,react.useRef)({started:false,failed:false,startedAt:null});'
  + 'const dshmOpen=dshmSession!==null&&dshmSession.openState===' + q('open') + ';'
  + 'const dshmExhausted=dshmOpen&&dshmSession.hasMore===false;'
  + 'const dshmStable=dshmOpen&&dshmHistory.current.started===true'
  + '&&dshmSession.loadingOlder!==true'
  + '&&dshmHistory.current.startedAt!==null'
  + '&&dshmHistory.current.startedAt!==dshmSnapshot;'
  + 'const dshmConfirmed=dshmExhausted||dshmStable;'
  + '(0,react.useEffect)(()=>{'
  + 'if(dshmAssistant===null)return;'
  + 'const id=dshmAssistant.target&&typeof dshmAssistant.target.messageId===' + q('string')
  + '?dshmAssistant.target.messageId:' + q('') + ';'
  + '__dshmNativeAssistantActionsStatus(sessionId,id,'
  + '__dshmNativeAssistantActionsError(dshmAssistant,dshmHistory.current,dshmConfirmed))'
  + '},[dshmAssistant,dshmSession,dshmSnapshot,sessionId,dshmConfirmed]);'
  + '(0,react.useEffect)(()=>{'
  + 'if(dshmAssistant===null||dshmAssistant.valid!==true)return;'
  + 'if(dshmAssistant.state!==' + q('pending') + ')return;'
  + 'if(!dshmOpen||dshmSession.hasMore!==true||dshmSession.loadingOlder===true)return;'
  + 'if(dshmHistory.current.started)return;'
  + 'dshmHistory.current.started=true;dshmHistory.current.startedAt=dshmSnapshot;'
  + 'const id=dshmAssistant.target.messageId;'
  + 'const fail=()=>{dshmHistory.current.failed=true;'
  + '__dshmNativeAssistantActionsStatus(sessionId,id,' + q('assistant-actions-history-failed') + ')};'
  + 'try{Promise.resolve(loadThrough(dshmAssistant.target.seq)).then(null,fail)}catch(_dshm){fail()}'
  + '},[dshmAssistant,dshmSession,dshmSnapshot,loadThrough,sessionId]);';

// 上一代（V1）VIEW_HOOK：两处模式门直接读全局，只认 assistant-actions（无 action-card）。
const LEGACY_VIEW_HOOK = VIEW_HOOK_V2.replaceAll(VIEW_MODE_CHECK, LEGACY_VIEW_MODE_CHECK);

// 当前 VIEW_HOOK：唯一差异是把表面模式显式传给选择器（assistant-render 才选 assistant-step）。
const VIEW_HOOK = VIEW_HOOK_V2.replace(
  'globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__),',
  'globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__,__dshmNativeAssistantSurfaceMode()),',
);

const ENTRIES_TAIL = 'const entries=(0,react.useMemo)('
  + '()=>dshmAssistant!==null?dshmAssistant.entries:'
  + '(groupedEntries??order.map(key=>({kind:' + q('node') + ',key}))),'
  + '[groupedEntries,order,dshmAssistant]);';
const ENTRIES_PATCHED = 'const order=useChat(s=>s.order);'
  + `const groupedEntries=useConversation(snapshot=>snapshot.views.grouped(${q('chat')})?.entries);`
  + VIEW_HOOK
  + ENTRIES_TAIL;

const NAV_PATCHED = NAV_MARKER
  + 'const turnNavigationItems=useChat(s=>dshmAssistant!==null?__DSHM_NATIVE_ASSISTANT_EMPTY_NAV:s.navigation.items());';

// 单模式分支：先过会话门，再只输出原版已绑定的 assistantActions ReactNode 容器。
const TAIL_HOOK_V2 = TAIL_MARKER
  + 'const dshmMode=__dshmNativeAssistantSurfaceMode();'
  + 'const dshmTarget=globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;'
  + 'if(dshmMode===' + q('action-card')
  + '&&dshmTarget!==null&&typeof dshmTarget===' + q('object')
  + '&&typeof sessionId===' + q('string') + '&&sessionId.length>0'
  + '&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'
  + '&&data.closing!==null&&data.closing!==void 0'
  + '&&data.closing.finalNode!==null&&data.closing.finalNode!==void 0'
  + '&&data.closing.finalNode.messageId===dshmTarget.messageId'
  + '&&data.turn===dshmTarget.turn'
  + '&&data.seq===dshmTarget.seq){'
  + 'const dshmCardId=globalThis.__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__;'
  + 'if(typeof dshmCardId!==' + q('string') + '||dshmCardId.length===0)return null;'
  + 'return (0,react_jsx_runtime.jsx)(' + q('section')
  + ',{"data-dshm-native-action-card-turn":dshmCardId,'
  + '"data-dshm-native-plugin-session":sessionId,'
  + 'children:tail})'
  + '}'
  + 'if(dshmMode===' + q('action-card') + ')return null;'
  + 'if(dshmMode===' + q('assistant-actions')
  + '&&dshmTarget!==null&&typeof dshmTarget===' + q('object')
  + '&&typeof sessionId===' + q('string') + '&&sessionId.length>0'
  + '&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'
  + '&&data.closing!==null&&data.closing!==void 0'
  + '&&data.closing.finalNode!==null&&data.closing.finalNode!==void 0'
  + '&&data.closing.finalNode.messageId===dshmTarget.messageId){'
  + 'const dshmId=data.closing.finalNode.messageId;'
  + 'return (0,react_jsx_runtime.jsx)(' + q('div')
  + ',{"data-dshm-native-assistant-actions":dshmId,'
  + '"data-dshm-assistant-session-id":sessionId,'
  + 'children:renderSlot(' + q('conversation.chat.assistant-actions')
  + ',{messageId:dshmId})})'
  + '}';

const TAIL_HOOK = TAIL_MARKER
  + 'const dshmMode=__dshmNativeAssistantSurfaceMode();'
  + 'const dshmTarget=globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;'
  + 'if(dshmMode===' + q('action-card')
  + '&&dshmTarget!==null&&typeof dshmTarget===' + q('object')
  + '&&typeof sessionId===' + q('string') + '&&sessionId.length>0'
  + '&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'
  + '&&data.closing!==null&&data.closing!==void 0'
  + '&&data.closing.finalNode!==null&&data.closing.finalNode!==void 0'
  + '&&data.closing.finalNode.messageId===dshmTarget.messageId'
  + '&&data.turn===dshmTarget.turn'
  + '&&data.seq===dshmTarget.seq){'
  + 'const dshmCardId=globalThis.__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__;'
  + 'if(typeof dshmCardId!==' + q('string') + '||dshmCardId.length===0)return null;'
  + 'return (0,react_jsx_runtime.jsx)(' + q('section')
  + ',{"data-dshm-native-action-card-turn":dshmCardId,'
  + '"data-dshm-native-plugin-session":sessionId,'
  + 'children:tail})'
  + '}'
  + 'if(dshmMode===' + q('action-card') + ')return null;'
  + 'if(dshmMode===' + q('assistant-actions')
  + '&&dshmTarget!==null&&typeof dshmTarget===' + q('object')
  + '&&typeof sessionId===' + q('string') + '&&sessionId.length>0'
  + '&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'
  + '&&data.closing!==null&&data.closing!==void 0'
  + '&&data.closing.finalNode!==null&&data.closing.finalNode!==void 0'
  + '&&data.closing.finalNode.messageId===dshmTarget.messageId){'
  + 'const dshmId=data.closing.finalNode.messageId;'
  // 原版 TurnTailNodeView 的根 `[data-turn-tail]` 同时装 `conversation.chat.turnTail`
  // 与 `conversation.chat.assistant-actions`。只投影动作会让轮次尾部扩展（action-cards /
  // schedule 等注册的 turnTail）在原生侧静默缺失，所以卡里两段都放：tail 是 stock 已经
  // 算好的 `renderSlot('conversation.chat.turnTail', owner)`，不重算、不改语义。
  + 'return (0,react_jsx_runtime.jsx)(' + q('div')
  + ',{"data-dshm-native-assistant-actions":dshmId,'
  + '"data-dshm-assistant-session-id":sessionId,'
  + 'children:[tail,renderSlot(' + q('conversation.chat.assistant-actions')
  + ',{messageId:dshmId})]})'
  + '}';

// ── ④ ChatView 的 flow div：只加两个 data 属性，不换渲染器 ─────────────────
// 锚点逐字钉在编译产物里唯一的 `"data-chat-flow":""` 属性上；紧随其后的
// `"data-chat-motion"` 证明命中点是 ChatView 的 column div。属性仅在
// assistant-render 且选择结果 ok（唯一 assistant-step）时展开，其它模式
// 展开 `{}`，输出与 stock 完全一致。
const FLOW_ANCHOR = 'className:ChatView_module_css_default.column,"data-chat-flow":' + q('') + ',';
const FLOW_CONDITION = '__dshmNativeAssistantSurfaceMode()===' + q('assistant-render')
  + '&&dshmAssistant!==null&&dshmAssistant.state===' + q('ok');
const FLOW_ATTRS = '{"data-dshm-native-assistant-render":dshmAssistant.target.messageId,'
  + '"data-dshm-assistant-session-id":sessionId}';
const FLOW_VALUE = '(' + FLOW_CONDITION + '?' + FLOW_ATTRS + ':{})';
const FLOW_SPREAD = '...' + FLOW_VALUE;
const FLOW_TAG = FLOW_MARKER + FLOW_ANCHOR + FLOW_SPREAD + ',';

const USER_BEFORE_ANCHOR = 'function UserMessageNodeView({node,renderFactorySlot,loadImage,renderSlotChain,t}){const data=node.data;';
// rc.2 passes renderSlot for conversation.chat.user-actions. Preserve the stock
// branch after data=node.data, including its renderActions callback.
const USER_ACTIONS_ANCHOR = 'function UserMessageNodeView({node,renderFactorySlot,loadImage,renderSlotChain,renderSlot,t}){const data=node.data;';
const USER_BEFORE_CHAIN_CALL = "renderSlotChain('conversation.chat.user.before',"
  + '{source:data.source,kind:node.kind},{fallback:null})';
/*
 * 链渲染必须容错：`renderSlotChain` 由槽运行时按注册条目的 `children`（kind:'chain'）
 * 注进 kit（`dsh-client-ui-renderer` 的 kit 组装：`Object.values(entry.children).some(
 * spec=>spec.kind==='chain')` 才会给），而 `conversation.chat.node` 的 key=`user`
 * 条目**声明了 children 却不像 key=`steering` 那样在 `inject` 里兜底**
 * （steering 给的是 `renderSlotChain:()=>null`）。第三方若用别的条目路由 user 节点，
 * kit 里就没有这个函数 ⇒ 直接调用是 TypeError，整条槽条目判 crashed（被外层
 * error boundary 兜住，页面只看到空面）。这里取「没有渲染器就交空链」，与 steering
 * 的 stub 同语义；渲染器在场时行为完全不变。
 */
const USER_BEFORE_CHAIN_GUARD = "typeof renderSlotChain==='function'";
const USER_BEFORE_CHAIN_VALUE = `${USER_BEFORE_CHAIN_GUARD}?${USER_BEFORE_CHAIN_CALL}:null`;
const USER_BEFORE_HOOK_V4 = USER_BEFORE_MARKER
  + `function UserMessageNodeView({node,renderFactorySlot,loadImage,renderSlotChain,sessionId,t}){const data=node.data;
if(__dshmNativeAssistantSurfaceMode()==='user-before'){
  const target=globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
  if(!target||node.kind!=='user'||data.messageId!==target.messageId||data.seq!==target.seq
    ||sessionId!==globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__)return null;
  return (0,react_jsx_runtime.jsx)('section',{
    'data-dshm-native-user-before':data.messageId,
    'data-dshm-native-plugin-session':sessionId,
    children:${USER_BEFORE_CHAIN_VALUE}
  });
}`;
/** 上一版（无守卫，2026-12-14 02:28 之前打进暂存树的那一份）：暂存树里在场时必须整段升级。 */
const USER_BEFORE_HOOK_V4_UNGUARDED =
  USER_BEFORE_HOOK_V4.replace(USER_BEFORE_CHAIN_VALUE, USER_BEFORE_CHAIN_CALL);

/** 子槽族模式集合（页面侧与宿主侧同字面量）：只有这四个模式才进入子槽分支。 */
const USER_SLOT_MODE_GUARD = "dshmMode==='user-images'||dshmMode==='user-content'"
  + "||dshmMode==='user-text'||dshmMode==='user-text-node'";

/**
 * 用户节点渲染器（stock prefix 注入）：
 *
 *   · `user-before` —— 只投影 before 链（上一轮既有行为，逐字保留）；
 *   · `user-images` —— 逐个图片附件调**原版** `conversation.chat.user.images`；
 *   · `user-content` —— 调**原版** `conversation.chat.user.content` 整段内容栈；
 *   · `user-text` / `user-text-node` —— 调**原版** `conversation.user.text`，文本解析与
 *     `conversation.user.text.node` 的内联分派仍由原版工厂完成，不重画。
 *
 * 每条子槽分支都先过「模式 + 权威消息 id + seq + 注入会话」四重门；任一门不符即
 * `return null`，原生气泡照常显示，页面侧不会伪造内容。注入片段只替换 stock 函数的
 * 前缀，函数体右花括号仍由 stock 余下代码提供，因此这里不写函数收尾。
 */
const USER_BEFORE_HOOK_V5 = USER_BEFORE_MARKER
  + `function UserMessageNodeView({node,renderFactorySlot,loadImage,renderSlotChain,renderSlot,sessionId,t}){const data=node.data;
const dshmMode=__dshmNativeAssistantSurfaceMode();
if(dshmMode==='user-before'){
  const target=globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
  if(!target||node.kind!=='user'||data.messageId!==target.messageId||data.seq!==target.seq
    ||sessionId!==globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__)return null;
  return (0,react_jsx_runtime.jsx)('section',{
    'data-dshm-native-user-before':data.messageId,
    'data-dshm-native-plugin-session':sessionId,
    children:${USER_BEFORE_CHAIN_VALUE}
  });
}
if(${USER_SLOT_MODE_GUARD}){
const dshmTarget=globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
if(!dshmTarget||node.kind!=='user'||data.messageId!==dshmTarget.messageId||data.seq!==dshmTarget.seq
  ||sessionId!==globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__)return null;
const dshmParts=__dshmNativeUserParts(data.content);
if(dshmMode==='user-images'){
  const dshmRows=[];
  if(typeof renderSlot==='function'){
    for(let dshmIndex=0;dshmIndex<dshmParts.attachments.length;dshmIndex+=1){
      const dshmAttachment=dshmParts.attachments[dshmIndex];
      if(!dshmAttachment||dshmAttachment.type!=='image')continue;
      dshmRows.push((0,react_jsx_runtime.jsx)('div',{
        'data-dshm-user-image-index':dshmIndex,
        children:renderSlot('conversation.chat.user.images',{
          images:[dshmAttachment.image],loadImage,align:'end',
          compact:dshmParts.attachments.length>1})
      },'image:'+dshmIndex));
    }
  }
  return (0,react_jsx_runtime.jsx)('section',{
    'data-dshm-native-user-images':data.messageId,
    'data-dshm-native-plugin-session':sessionId,
    children:dshmRows
  });
}
if(typeof renderFactorySlot!=='function')return null;
if(dshmMode==='user-content'){
  const dshmPrepared={
    text:dshmParts.text,attachments:dshmParts.attachments,extraBlocks:dshmParts.extraBlocks
  };
  if(Array.isArray(data.referenceLabels))dshmPrepared.referenceLabels=data.referenceLabels;
  return (0,react_jsx_runtime.jsx)('section',{
    'data-dshm-native-user-content':data.messageId,
    'data-dshm-native-plugin-session':sessionId,
    children:renderFactorySlot('conversation.chat.user.content',{
      content:dshmPrepared,loadImage,facts:__dshmNativeUserFacts(data),interactive:true})
  });
}
const dshmTextAttr=dshmMode==='user-text-node'
  ?'data-dshm-native-user-text-node':'data-dshm-native-user-text';
const dshmTextProps={
  'data-dshm-native-plugin-session':sessionId,
  children:renderFactorySlot('conversation.user.text',{
    text:dshmParts.text,facts:__dshmNativeUserFacts(data),interactive:true,ellipsis:false})
};
dshmTextProps[dshmTextAttr]=data.messageId;
return (0,react_jsx_runtime.jsx)('section',dshmTextProps);
}`;

// 持久用户消息的独立动作槽沿用同一条消息选择链。原版完整页面继续使用原有 MessageIconActions。
const USER_ACTIONS_MODE_GUARD = USER_SLOT_MODE_GUARD + "||dshmMode==='user-actions'";
const USER_BEFORE_HOOK_V6 = USER_BEFORE_HOOK_V5
  .replace(USER_SLOT_MODE_GUARD, USER_ACTIONS_MODE_GUARD)
  .replace("const dshmParts=__dshmNativeUserParts(data.content);", () => [
    "if(dshmMode==='user-actions'){",
    "  if(typeof renderSlot!=='function')return null;",
    "  return (0,react_jsx_runtime.jsx)('section',{",
    "    'data-dshm-native-user-actions':data.messageId,",
    "    'data-dshm-native-plugin-session':sessionId,",
    "    children:renderSlot('conversation.chat.user-actions',{messageId:data.messageId})",
    "  });",
    "}",
    "const dshmParts=__dshmNativeUserParts(data.content);"
  ].join("\n"));

// chat.node#user 可以被包装，包装器不一定得到原版 user 的子槽授权。
// 仅在专用文档内把动作声明交给同一 session 的原版 ChatFlow。包装器仍胜出，
// 真实用户节点只确认挂载，不持有、转交或伪造上层的 renderSlot。
const USER_WITNESS = "if(dshmMode==='user-actions')return (0,react_jsx_runtime.jsx)(__dshmUserSeat.Witness,{node,sessionId});";
const USER_BEFORE_HOOK_V7 = USER_BEFORE_HOOK_V6.replace(
  /if\(dshmMode==='user-actions'\)\{[\s\S]*?\n\}\nconst dshmParts=/,
  USER_WITNESS + '\nconst dshmParts=');

// user-before 也只允许原版目标 UserMessageNodeView 确认挂载。包装器传入的链函数不参与选举。
const USER_BEFORE_HOOK_V8 = USER_BEFORE_HOOK_V7.replace(
  /return \(0,react_jsx_runtime\.jsx\)\('section',\{\n    'data-dshm-native-user-before'[\s\S]*?\n  \}\);/,
  'return (0,react_jsx_runtime.jsx)(__dshmUserSeat.Witness,{node,sessionId});');

const USER_BEFORE_HOOK_V9 = USER_BEFORE_HOOK_V8.replace('const dshmMode=__dshmNativeAssistantSurfaceMode();', marker => marker + `
const dshmDoc=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
if(dshmDoc==='node-lane'&&node.kind==='user')return (0,react_jsx_runtime.jsx)(__dshmUserSeat.Witness,{node,sessionId});
// 其他透明文档没有前置链的渲染职责。普通 WebUI 与整段正文仍走原调用。
if(dshmDoc&&dshmDoc!=='conversation-body')renderSlotChain=()=>null;
`);

const USER_BEFORE_HOOK = USER_BEFORE_HOOK_V9.replace(
  /\/\/ .*?\nif\(dshmDoc&&dshmDoc!==.*?;\n/,
  `// The native body may be preloading while a lane still owns the attribution.
if(dshmDoc==='conversation-body'){
  const chain=renderSlotChain;
  renderSlotChain=(...args)=>(0,react_jsx_runtime.jsx)(__dshmUserSeat.Body,{chain,args,sessionId});
}else if(dshmDoc)renderSlotChain=()=>null;
`);

function createUserSeat(React, jsx, mode) {
  function subscribeBody(check) {
    globalThis.addEventListener('dshm-body-owner-change', check);
    return () => globalThis.removeEventListener('dshm-body-owner-change', check);
  }
  function bodyOwnsBefore() { return globalThis.__DSHM_BODY_OWNS_BEFORE__ === true; }
  function Body({ chain, args, sessionId }) {
    const owns = React.useSyncExternalStore(subscribeBody, bodyOwnsBefore, () => false);
    return owns && typeof sessionId === 'string' && sessionId &&
      sessionId === globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ && typeof chain === 'function'
      ? chain(...args) : null;
  }
  const channel = React.createContext(null);
  function matches(node, sessionId) {
    const target = globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
    return (mode() === 'user-actions' || mode() === 'user-before') && node?.kind === 'user' &&
      typeof sessionId === 'string' && sessionId.length > 0 &&
      sessionId === globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ &&
      typeof target?.messageId === 'string' && target.messageId.length > 0 &&
      node.data?.messageId === target.messageId && Number.isSafeInteger(target.seq) &&
      target.seq >= 0 && node.data.seq === target.seq;
  }
  // A lane owns just the decoration. The keyed winner still decides whether one
  // real UserMessageNodeView is mounted. Coordinates never enter React props.
  function LaneRow({ node, sessionId, turn, chain, children }) {
    const [mounted, update] = React.useState(0);
    const [active, setActive] = React.useState(false);
    const row = React.useRef(null);
    const { messageId, seq } = node.data;
    const owner = React.useMemo(() => ({ sessionId, messageId, seq, update, laneNode: node }), [sessionId, node]);
    React.useLayoutEffect(() => {
      const element = row.current;
      const check = () => {
        const api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        setActive(api?.mode === 'node-lane' && api.sessionId === sessionId &&
          api.beforeRowActive?.(element, node.key, turn, seq) === true);
      };
      element.addEventListener('dshm-before-seat', check);
      check();
      return () => element.removeEventListener('dshm-before-seat', check);
    }, [node.key, sessionId, turn, seq]);
    const decoration = active && mounted === 1 && typeof chain === 'function'
      ? chain('conversation.chat.user.before', { source: node.data.source, kind: node.kind }, { fallback: null })
      : null;
    return jsx.jsxs(React.Fragment, { children: [
      active ? jsx.jsx(channel.Provider, { value: owner, children }) : null,
      jsx.jsx('section', {
        ref: row, 'data-dshm-native-before-row': '', 'data-dshm-before-seq': seq,
        'data-dshm-native-plugin-session': sessionId, children: decoration
      })
    ] });
  }
  function Witness({ node, sessionId }) {
    const owner = React.useContext(channel);
    const exact = owner !== null && (owner.laneNode ? owner.laneNode === node : matches(node, sessionId)) &&
      owner.sessionId === sessionId && node.data.messageId === owner.messageId && node.data.seq === owner.seq;
    React.useLayoutEffect(() => {
      if (!exact) return;
      owner.update(n => n + 1);
      return () => owner.update(n => n - 1);
    }, [owner, exact]);
    return null;
  }
  function Frame({ node, sessionId, renderSlot, children }) {
    const [mounted, update] = React.useState(0);
    const { messageId, seq } = node.data;
    const owner = React.useMemo(() => ({ sessionId, messageId, seq, update }), [sessionId, messageId, seq]);
    const exact = matches(node, sessionId);
    let action = null;
    if (exact && mode() === 'user-before') {
      // 只有外层原版 ChatFlow 的会话授权可渲染链。未挂载、被压制或重复渲染时只报告空态。
      action = jsx.jsx('section', {
        'data-dshm-native-user-before': messageId,
        'data-dshm-native-plugin-session': sessionId,
        children: mounted === 1 && typeof renderSlot === 'function'
          ? renderSlot('conversation.chat.user.before', { source: node.data.source, kind: node.kind }, { fallback: null })
          : null
      });
    } else if (exact && mounted === 1) {
      action = jsx.jsx('section', {
        'data-dshm-native-user-actions': messageId,
        'data-dshm-native-plugin-session': sessionId,
        children: renderSlot('conversation.chat.user-actions', { messageId })
      });
    }
    return jsx.jsxs(React.Fragment, { children: [jsx.jsx(channel.Provider, { value: owner, children }), action] });
  }
  function wrap(node, sessionId, renderSlot, children, chain) {
    const doc = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    if (node?.kind === 'user' && doc === 'conversation-node') return null;
    if (node?.kind === 'user' && doc === 'node-lane') {
      const data = node.data;
      const location = node.location;
      const turn = location?.kind === 'step' || location?.kind === 'turn' ? location.turn.turn : undefined;
      if (typeof sessionId !== 'string' || !sessionId || sessionId !== globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ ||
        typeof data?.messageId !== 'string' || !data.messageId || node.key !== '13:input-message' + data.messageId ||
        !Number.isSafeInteger(data.seq) || data.seq < 0 || !Number.isSafeInteger(turn) || turn < 0 ||
        typeof chain !== 'function' || node.visibility === 'hidden') return null;
      return jsx.jsx(LaneRow, { node, sessionId, turn, chain, children },
        JSON.stringify([sessionId, node.key, turn, data.seq]));
    }
    if (mode() !== 'user-actions' && mode() !== 'user-before') return children;
    if (!matches(node, sessionId) || typeof renderSlot !== 'function') return null;
    return jsx.jsx(Frame, { node, sessionId, renderSlot: mode() === 'user-before' ? chain : renderSlot, children },
      JSON.stringify([sessionId, node.data.messageId, node.data.seq]));
  }
  return { Witness, wrap, Body };
}

const SEAT_MARKER = '/* DSHM_NATIVE_USER_ACTION_OWNER */';
const SEAT_RUNTIME = SEAT_MARKER + 'const __dshmUserSeat=(' +
  createUserSeat.toString().replace(/\r\n/g, '\n') + ')(react,react_jsx_runtime,__dshmNativeAssistantSurfaceMode);';
const FLOW_CHILD = '"conversation.chat.node":{kind:`keyed`,scope:`session`,inject:CHAT_NODE_INJECT}';
const BEFORE_CHILD = '"conversation.chat.user.before":{kind:`chain`,scope:`session`}';
const ACTION_CHILD = '"conversation.chat.user-actions":{kind:`list`,scope:`session`}';
const ACTION_MODE = "__dshmNativeAssistantSurfaceMode()==='user-actions'";
const BEFORE_MODE = "__dshmNativeAssistantSurfaceMode()==='user-before'";
const SEAT_PATCHES_V7 = [
  ['const ChatNodeSeat=(0,react.memo)(function ChatNodeSeat({nodeKey,',
    SEAT_RUNTIME + 'const ChatNodeSeat=(0,react.memo)(function ChatNodeSeat({sessionId:dshmSeatSession,nodeKey,'],
  ['function ChatFlow({entries,pendingInputs,', 'function ChatFlow({sessionId:dshmFlowSession,entries,pendingInputs,'],
  ['const seatProps={nodeStore,useChatNode,', 'const seatProps={sessionId:dshmFlowSession,nodeStore,useChatNode,'],
  [FLOW_CHILD, FLOW_CHILD + ',...(' + ACTION_MODE + '?{' + ACTION_CHILD + '}:{})'],
  [BEFORE_CHILD + ',' + ACTION_CHILD, BEFORE_CHILD + ',...(' + ACTION_MODE + '?{}:{' + ACTION_CHILD + '})'],
  ['children:renderSlot(`conversation.chat.node`,routedOwner,',
    'children:__dshmUserSeat.wrap(routedNode,dshmSeatSession,renderSlot,renderSlot(`conversation.chat.node`,routedOwner,'],
  ['payload:routedNode.data,truncatedLabel})})})});function chatRenderKey(',
    'payload:routedNode.data,truncatedLabel})}))})});function chatRenderKey('],
];

// 仅专用视图将对应的子槽声明转交给同会话 ChatFlow。普通文档保留 UserMessageNodeView 原有两项。
const SEAT_PATCHES_V8 = [
  [SEAT_PATCHES_V7[0][0], SEAT_PATCHES_V7[0][1].replace('dshmSeatSession,nodeKey,', 'dshmSeatSession,dshmChain,nodeKey,')],
  [SEAT_PATCHES_V7[1][0], 'function ChatFlow({sessionId:dshmFlowSession,renderSlotChain:dshmChain,entries,pendingInputs,'],
  [SEAT_PATCHES_V7[2][0], 'const seatProps={sessionId:dshmFlowSession,dshmChain,nodeStore,useChatNode,'],
  [FLOW_CHILD, SEAT_PATCHES_V7[3][1] + ',...(' + BEFORE_MODE + '?{' + BEFORE_CHILD + '}:{})'],
  [BEFORE_CHILD + ',' + ACTION_CHILD, '...(' + BEFORE_MODE + '?{}:{' + BEFORE_CHILD +
    '}),...(' + ACTION_MODE + '?{}:{' + ACTION_CHILD + '})'],
  SEAT_PATCHES_V7[5],
  [SEAT_PATCHES_V7[6][0], 'payload:routedNode.data,truncatedLabel})}),dshmChain)})});function chatRenderKey('],
];

const LANE_BEFORE_MODE = '(' + BEFORE_MODE + "||globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==='node-lane')";
const SEAT_PATCHES = SEAT_PATCHES_V8.map(([before, after]) => [before, after.replace(BEFORE_MODE, LANE_BEFORE_MODE)]);

function patchUserActionOwner(source) {
  // 已部署的 .40 初版只委托 user-actions。核准整个旧运行段后，按唯一锚点原位升级。
  if (source.includes(SEAT_MARKER) && !source.includes(SEAT_RUNTIME)) {
    const at = source.indexOf(SEAT_MARKER);
    const end = source.indexOf('const ChatNodeSeat=', at);
    const old = source.slice(at, end);
    const digest = createHash('sha256').update(old).digest('hex');
    const legacy = digest === '59ac09cb2219cf9d6e120b14c49f02b9385f536422bd92009244e3853ecacad0'
      ? SEAT_PATCHES : digest === 'ee0f94a79fc9ffe5d408b2cf23cbc1605ffe8ec224be07b80e6b8cb39b2c0ae6'
      ? SEAT_PATCHES_V8 : digest === '3fb96f7157bdec17f1b1375ef76436f4fa3e170b0c323af00efd2b3f6b52e27d'
        ? SEAT_PATCHES_V7 : null;
    if (end < 0 || countHits(source, SEAT_MARKER) !== 1 || !legacy) {
      throw new Error('[pack-core] user action owner anchor changed: unknown runtime');
    }
    source = source.replace(old, () => SEAT_RUNTIME);
    for (const [before, after] of legacy) {
      if (countHits(source, after) !== 1) throw new Error('[pack-core] user action owner anchor changed: legacy');
      source = source.replace(after, () => before);
    }
  }
  const installed = source.includes(SEAT_MARKER);
  for (const [before, after] of SEAT_PATCHES) {
    const anchor = installed ? after : before;
    const hits = countHits(source, anchor);
    if (hits !== 1) throw new Error('[pack-core] user action owner anchor changed: hits=' + hits);
    if (!installed) source = source.replace(before, () => after);
  }
  return source;
}

// 上一版 tail 注入以「直接读全局模式」开头；没有 action-card 分支。
const LEGACY_TAIL_PREFIXES = [
  TAIL_MARKER + 'const dshmMode=' + SURFACE_MODE_GLOBAL + ';',
  TAIL_MARKER + 'if(' + SURFACE_MODE_GLOBAL + '===' + q('assistant-actions'),
];

function countHits(source, anchor) {
  return source.split(anchor).length - 1;
}

/** 锚点所在的最近一个 `function Name(`；用于证明插入点确实在目标组件里。 */
function enclosingFunction(source, index) {
  const pattern = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  const before = source.slice(0, index);
  let match;
  let name = null;
  while ((match = pattern.exec(before)) !== null) name = match[1];
  return name;
}

function patchOnce(source, marker, anchor, replacement, label, owner) {
  if (source.includes(marker)) return source;
  const hits = countHits(source, anchor);
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin assistant-actions ${label} anchor changed: hits=${hits}, expected 1`);
  }
  if (owner) {
    const actual = enclosingFunction(source, source.indexOf(anchor));
    if (actual !== owner) {
      throw new Error(`[pack-core] Native plugin assistant-actions ${label} anchor is not inside ${owner} (owner=${actual ?? 'none'})`);
    }
  }
  return source.replace(anchor, () => replacement);
}

/**
 * 已打过标记的暂存树：只做「精确旧片段 → 当前片段」整段替换。
 * 当前片段在场即 no-op；否则必须命中恰好一种已知旧片段（V2 / V1），
 * 且在所属函数里；两者都不是、或旧片段重复，一律 fail-loud。
 */
function upgradeExact(source, marker, current, previous, label, owner) {
  const hits = countHits(source, marker);
  if (hits === 0) return null;
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin assistant-actions ${label} marker changed: hits=${hits}, expected 1`);
  }
  const markerIndex = source.indexOf(marker);
  if (owner && enclosingFunction(source, markerIndex) !== owner) {
    throw new Error(`[pack-core] Native plugin assistant-actions ${label} marker is not inside ${owner}`);
  }
  const currentHits = countHits(source, current);
  if (currentHits > 1) {
    throw new Error(`[pack-core] Native plugin assistant-actions ${label} previous snippet changed: hits=${currentHits}, expected 1`);
  }
  if (currentHits === 1) {
    for (const snippet of previous) {
      if (countHits(source, snippet) !== 0) {
        throw new Error(`[pack-core] Native plugin assistant-actions ${label} previous snippet changed: current and previous both present`);
      }
    }
    return source;
  }
  let matched = null;
  for (const snippet of previous) {
    const snippetHits = countHits(source, snippet);
    if (snippetHits > 1) {
      throw new Error(`[pack-core] Native plugin assistant-actions ${label} previous snippet changed: hits=${snippetHits}, expected 1`);
    }
    if (snippetHits === 1) {
      if (matched !== null) {
        throw new Error(`[pack-core] Native plugin assistant-actions ${label} previous snippet changed: multiple previous snippets present`);
      }
      matched = snippet;
    }
  }
  if (matched === null) {
    throw new Error(`[pack-core] Native plugin assistant-actions ${label} previous snippet changed: hits=0, expected 1 of ${previous.length}`);
  }
  if (owner && enclosingFunction(source, source.indexOf(matched)) !== owner) {
    throw new Error(`[pack-core] Native plugin assistant-actions ${label} previous snippet is not inside ${owner}`);
  }
  return source.replace(matched, () => current);
}

function migrateViewHelper(source) {
  const upgraded = upgradeExact(
    source, HELPER_MARKER, HELPER_BLOCK, [HELPER_V5, HELPER_V4, HELPER_V3, HELPER_V2, HELPER_V1], 'ChatView helper',
  );
  return upgraded ?? patchOnce(
    source, HELPER_MARKER, CHATVIEW_ANCHOR, HELPER_BLOCK + CHATVIEW_ANCHOR, 'ChatView helper',
  );
}

function migrateViewEntries(source) {
  const upgraded = upgradeExact(
    source, VIEW_MARKER, VIEW_HOOK, [VIEW_HOOK_V2, LEGACY_VIEW_HOOK], 'ChatView entries', 'ChatView',
  );
  return upgraded ?? patchOnce(
    source, VIEW_MARKER, ENTRIES_HEAD, ENTRIES_PATCHED, 'ChatView entries', 'ChatView',
  );
}

/**
 * 上一版 tail 注入以直接读全局模式开头、只含 assistant-actions、没有 action-card；
 * 精确旧文本未见，保留「标记 → closing 守卫」的紧凑区间校验。
 */
function migrateTailContainer(source) {
  if (countHits(source, TAIL_MARKER) === 0) {
    return patchOnce(
      source, TAIL_MARKER, TURNTAIL_GUARD_ANCHOR, TAIL_HOOK + TURNTAIL_GUARD_ANCHOR,
      'TurnTailNodeView container', 'TurnTailNodeView',
    );
  }
  const markerHits = countHits(source, TAIL_MARKER);
  if (markerHits !== 1) {
    throw new Error(`[pack-core] Native plugin assistant-actions TurnTail marker changed: hits=${markerHits}, expected 1`);
  }
  const markerIndex = source.indexOf(TAIL_MARKER);
  if (enclosingFunction(source, markerIndex) !== 'TurnTailNodeView') {
    throw new Error('[pack-core] Native plugin assistant-actions TurnTail marker is not inside TurnTailNodeView');
  }
  const guardHits = countHits(source, TURNTAIL_GUARD_ANCHOR);
  if (guardHits !== 1) {
    throw new Error(`[pack-core] Native plugin assistant-actions TurnTail closing guard changed: hits=${guardHits}, expected 1`);
  }
  const guardIndex = source.indexOf(TURNTAIL_GUARD_ANCHOR);
  if (guardIndex < markerIndex) {
    throw new Error('[pack-core] Native plugin assistant-actions TurnTail closing guard precedes the marker');
  }
  const span = source.slice(markerIndex, guardIndex);
  if (span === TAIL_HOOK) return source;
  // V2（只投影 assistant-actions）→ V3（同一张卡里补上 turnTail）：整段等长替换，
  // 位置、标记、与 stock closing 守卫的相对顺序都不变。
  if (span === TAIL_HOOK_V2) {
    return source.slice(0, markerIndex) + TAIL_HOOK + source.slice(guardIndex);
  }
  const legacy = LEGACY_TAIL_PREFIXES.some((prefix) => span.startsWith(prefix))
    && countHits(span, 'action-card') === 0
    && countHits(span, q('assistant-actions')) === 1
    && countHits(span, '"data-dshm-native-assistant-actions"') === 1;
  if (!legacy) {
    throw new Error('[pack-core] Native plugin assistant-actions TurnTail previous snippet changed; refusing to replace');
  }
  return source.slice(0, markerIndex) + TAIL_HOOK + source.slice(guardIndex);
}

export function nativePluginAssistantActionsViewSource(source) {
  const withHelper = migrateViewHelper(source);
  const withEntries = migrateViewEntries(withHelper);
  const withNav = patchOnce(
    withEntries,
    NAV_MARKER,
    NAV_ANCHOR,
    NAV_PATCHED,
    'ChatView navigation',
    'ChatView',
  );
  const withRail = patchRail(withNav);
  return patchOnce(
    withRail,
    FLOW_MARKER,
    FLOW_ANCHOR,
    FLOW_TAG,
    'ChatView flow',
    'ChatView',
  );
}

export function nativePluginAssistantActionsTailSource(source) {
  const withContainer = migrateTailContainer(source);
  return patchOnce(
    withContainer,
    TAIL_SESSION_MARKER,
    TURNTAIL_SIGNATURE_ANCHOR,
    TURNTAIL_SESSION_PATCHED,
    'TurnTailNodeView sessionId',
  );
}

/**
 * user-before 节点的链渲染守卫：新树走 patchOnce，已打过标记的暂存树走 upgradeExact
 * （否则整个容器会把上一版「无守卫」原样带上，重打包也不会升级）。
 */
function migrateUserBefore(source) {
  const upgraded = upgradeExact(
    source, USER_BEFORE_MARKER, USER_BEFORE_HOOK,
    [USER_BEFORE_HOOK_V9, USER_BEFORE_HOOK_V8, USER_BEFORE_HOOK_V7, USER_BEFORE_HOOK_V6, USER_BEFORE_HOOK_V5, USER_BEFORE_HOOK_V4, USER_BEFORE_HOOK_V4_UNGUARDED],
    'UserMessageNodeView chain',
  );
  if (upgraded !== undefined && upgraded !== null) return upgraded;
  if (source.includes(USER_BEFORE_ANCHOR) && source.includes(USER_ACTIONS_ANCHOR)) {
    throw new Error('[pack-core] Native plugin assistant-actions UserMessageNodeView chain anchor changed: hits=2');
  }
  const anchor = source.includes(USER_ACTIONS_ANCHOR) ? USER_ACTIONS_ANCHOR : USER_BEFORE_ANCHOR;
  return patchOnce(
    source, USER_BEFORE_MARKER, anchor, USER_BEFORE_HOOK, 'UserMessageNodeView chain',
  );
}

export function nativePluginAssistantActionsSource(source) {
  const withTail = nativePluginAssistantActionsTailSource(nativePluginAssistantActionsViewSource(source));
  const patched = patchUserActionOwner(migrateUserBefore(withTail));
  const anchor = 'const firstSeq=firstKey===void 0?null:nodeStore.get(firstKey)?.anchorSeq??null;';
  const next = 'const lastKey=order.at(-1)??null;';
  const count = countHits(patched, '/* DSHM_NATIVE_NODE_LANE_HISTORY */');
  const current = anchor + nativeNodeLaneHistoryHook + next;
  const known = [current, anchor + nativeNodeLaneHistoryHookV2 + next, anchor + nativeNodeLaneHistoryHookV1 + next];
  const seam = count === 0 ? anchor + next : count === 1 && known.find(value => patched.includes(value));
  if (!seam || countHits(patched, seam) !== 1 || enclosingFunction(patched, patched.indexOf(seam)) !== 'ChatView') {
    throw new Error('[pack-core] node-lane history anchor changed');
  }
  return patchNodeLaneHistoryBinding(seam === current ? patched : patched.replace(seam, () => current));
}

export function patchNativePluginAssistantActions(stage, log = () => {}) {
  const file = join(stage, nativePluginAssistantActionsFile);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native plugin assistant-actions: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginAssistantActionsSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin assistant-actions hook: selection + single flow entry + stock actions container');
  return true;
}

// ── 离线夹具与自检 ─────────────────────────────────────────────────────────
function makeSnapshot({ turn = 3, tails = [], assistants = [], firstSeq = 1, lastSeq = 10 } = {}) {
  const order = [];
  const keys = [];
  const nodes = new Map();
  const push = (key, node) => {
    order.push(key);
    nodes.set(key, node);
  };
  push('head', { kind: 'message', anchorSeq: firstSeq });
  push('last', { kind: 'message', anchorSeq: lastSeq });
  for (const [index, tail] of tails.entries()) {
    const key = `tail-${index}`;
    keys.push(key);
    nodes.set(key, tail);
  }
  for (const [index, assistant] of assistants.entries()) {
    const key = `assistant-${index}`;
    keys.push(key);
    nodes.set(key, assistant);
  }
  return {
    order,
    nodes,
    locations: { getTurn: (value) => (value === turn ? keys : []) },
  };
}

const tailNode = ({ messageId = 'msg-1', nodeSeq = 9, endSeq = 9, turn = 3 } = {}) => ({
  kind: 'turn-tail',
  data: { turn, seq: nodeSeq, closing: { finalNode: { messageId, seq: endSeq } } },
});

const assistantNode = ({
  kind = 'assistant-step', messageId = 'msg-1', seq = 9, status = 'settled',
} = {}) => ({
  kind,
  data: { status, finalNode: { messageId, seq } },
});

function checkBeforeOwner(create = createUserSeat.toString()) {
  const env = { __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: 'node-lane', __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's' };
  const node = { key: '13:input-messagem', kind: 'user', location: { kind: 'turn', turn: { turn: 2 } },
    data: { seq: 7, messageId: 'm', source: { kind: 'user' } } };
  const row = { addEventListener() {}, removeEventListener() {} };
  let mounted = 0, active = false, binding = null, requests = 0;
  const react = {
    createContext: () => ({ Provider: 'provider' }), useContext: () => binding,
    useState: value => value === false ? [active, v => { active = v; }] : [mounted, fn => { mounted = fn(mounted); }],
    useRef: () => ({ current: row }), useMemo: fn => fn(), useLayoutEffect: fn => fn(),
    useSyncExternalStore: (_, read) => read()
  };
  const jsx = (type, props) => ({ type, props });
  const seat = new Function('globalThis', 'return (' + create + ')')(env)(react, { jsx, jsxs: jsx }, () => '');
  const chain = (name, args, opts) => {
    assert.equal(name, 'conversation.chat.user.before');
    assert.equal(args.source, node.data.source);
    assert.equal(args.kind, node.kind);
    assert.equal(opts.fallback, null);
    requests++;
    return 'ok';
  };
  const wrap = (n = node, s = 's') => seat.wrap(n, s, null, 'winner', chain);
  for (const patch of [{ key: 'm' }, { visibility: 'hidden' }, { location: {} },
    { data: { ...node.data, seq: '7' } }]) assert.equal(wrap({ ...node, ...patch }), null);
  assert.equal(wrap(node, 'wrong'), null);
  const parent = wrap();
  const render = () => parent.type(parent.props).props.children;
  assert.equal(render()[0], null);
  env.__DSHM_NATIVE_PLUGIN_SURFACE__ = { mode: 'node-lane', sessionId: 's',
    beforeRowActive: (element, key, turn, seq) => element === row && key === node.key && turn === 2 && seq === 7 };
  render();
  binding = render()[0].props.value;
  seat.Witness({ node: { ...node }, sessionId: 's' });
  assert.equal(mounted, 0);
  assert.equal(render()[1].props.children, null);
  seat.Witness({ node, sessionId: 's' });
  assert.equal(render()[1].props.children, 'ok');
  seat.Witness({ node, sessionId: 's' });
  assert.equal(render()[1].props.children, null);
  assert.equal(requests, 1);
  env.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'conversation-node';
  assert.equal(wrap(), null);
  env.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = '';
  assert.equal(wrap(), 'winner');
  env.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'conversation-body';
  const body = sessionId => seat.Body({ chain, sessionId, args: ['conversation.chat.user.before',
    { source: node.data.source, kind: node.kind }, { fallback: null }] });
  assert.equal(body('s'), null);
  env.__DSHM_BODY_OWNS_BEFORE__ = true;
  assert.equal(body('wrong'), null);
  assert.equal(body('s'), 'ok');
  assert.equal(requests, 2);
}

function selfTest() {
  checkBeforeOwner();
  for (const clause of ['owner.laneNode === node', 'active && mounted === 1', 'owns && typeof sessionId']) {
    const changed = createUserSeat.toString().replace(clause, clause.startsWith('owns') ? 'typeof sessionId' : 'true');
    assert.notEqual(changed, createUserSeat.toString());
    assert.throws(() => checkBeforeOwner(changed), { name: 'AssertionError' });
  }
  const stockActions = 'const userActions=renderSlot("conversation.chat.user-actions",{messageId:data.messageId});}';
  for (const signature of [USER_BEFORE_ANCHOR, USER_ACTIONS_ANCHOR]) {
    const once = migrateUserBefore(signature + stockActions);
    assert.equal(once, USER_BEFORE_HOOK + stockActions);
    assert.equal(migrateUserBefore(once), once);
  }
  assert.throws(() => migrateUserBefore(USER_BEFORE_ANCHOR + USER_ACTIONS_ANCHOR), /hits=2/);
  for (const hook of [USER_BEFORE_HOOK_V6, USER_BEFORE_HOOK_V8, USER_BEFORE_HOOK_V9]) {
    assert.equal(migrateUserBefore(hook + stockActions), USER_BEFORE_HOOK + stockActions);
  }
  const originalSeat = SEAT_PATCHES.map(([before]) => before).join('\n');
  const patchedSeat = patchUserActionOwner(originalSeat);
  assert.equal(patchUserActionOwner(patchedSeat), patchedSeat);
  for (const [before, after] of SEAT_PATCHES) {
    assert.throws(() => patchUserActionOwner(originalSeat.replace(before, '')), /owner anchor changed/);
    assert.throws(() => patchUserActionOwner(patchedSeat.replace(after, '')), /owner anchor changed/);
  }
  assert.throws(() => migrateUserBefore(USER_ACTIONS_ANCHOR.replace('renderSlot,t', 'other,t')), /hits=0/);
  const viewFixture = `${CHATVIEW_ANCHOR}${ENTRIES_HEAD}${NAV_ANCHOR}${RAIL_ANCHOR}`
    + FLOW_ANCHOR + '"data-chat-motion":void 0}';
  const tailFixture = `${TURNTAIL_SIGNATURE_ANCHOR}`
    + 'const data=node.data;const tail=null;const closing=null;'
    + `${TURNTAIL_GUARD_ANCHOR}null}`;

  // ── ① View：三处标记、原导航紧跟替换、幂等、fail-loud、所属函数 ─────────
  const viewOnce = nativePluginAssistantActionsViewSource(viewFixture);
  assert.notEqual(viewOnce, viewFixture, 'view anchors must be rewritten');
  assert.ok(viewOnce.includes(HELPER_MARKER), 'helper marker must be present');
  assert.ok(viewOnce.includes(VIEW_MARKER), 'view marker must be present');
  assert.ok(viewOnce.includes(NAV_MARKER), 'navigation marker must be present');
  assert.equal(viewOnce.split(HELPER_MARKER).length - 1, 1, 'helper must be declared exactly once');
  assert.equal(viewOnce.split(VIEW_MARKER).length - 1, 1, 'view hook must be declared exactly once');
  assert.equal(viewOnce.split(NAV_MARKER).length - 1, 1, 'navigation hook must be declared exactly once');
  assert.ok(viewOnce.includes(RAIL_MARKER), 'rail marker must be present');
  assert.equal(viewOnce.split(RAIL_MARKER).length - 1, 1, 'rail hook must be declared exactly once');
  assert.ok(viewOnce.includes('const railItems=(0,react.useMemo)('), 'rail must stay an unconditional memo');
  assert.ok(viewOnce.includes('()=>dshmAssistant!==null?[]:mergeTurnRailItems(turnNavigationItems,turnOutline)'),
    'mode must only blank the rail callback');
  assert.ok(viewOnce.includes('[turnNavigationItems,turnOutline,dshmAssistant!==null]'),
    'rail deps must gate the same boolean');
  const foldedFixture = viewFixture.replace(RAIL_ANCHOR, FOLDED_RAIL_ANCHOR);
  const foldedOnce = nativePluginAssistantActionsViewSource(foldedFixture);
  assert.ok(foldedOnce.includes(FOLDED_RAIL_PATCHED));
  assert.equal(nativePluginAssistantActionsViewSource(foldedOnce), foldedOnce);
  assert.throws(() => nativePluginAssistantActionsViewSource(foldedFixture + RAIL_ANCHOR), /hits=2/);
  assert.throws(() => nativePluginAssistantActionsViewSource(
    foldedFixture.replace('turnOutline,inheritedFolded]', 'turnOutline]')), /hits=0/);
  const rail = new Function('react', 'mergeTurnRailItems', 'turnNavigationItems', 'turnOutline',
    'inheritedFolded', 'dshmAssistant', FOLDED_RAIL_PATCHED + 'return railItems;');
  for (const folded of [false, true]) {
    for (const assistant of [null, {}]) {
      let memoCalls = 0;
      const react = { useMemo(fn, deps) {
        memoCalls++;
        assert.deepEqual(deps, ['nav', 'outline', folded, assistant !== null]);
        return fn();
      } };
      const result = rail(react, (...args) => args, 'nav', 'outline', folded, assistant);
      assert.equal(memoCalls, 1);
      assert.deepEqual(result, assistant ? [] : ['nav', folded ? undefined : 'outline']);
    }
  }
  assert.ok(viewOnce.includes('const groupedEntries=useConversation('), 'grouped entries must stay byte-identical');
  assert.ok(viewOnce.includes('const entries=(0,react.useMemo)('), 'entries must stay a memo');
  assert.ok(viewOnce.includes('dshmAssistant!==null?dshmAssistant.entries:'), 'mode must swap in the single entry');
  assert.ok(viewOnce.includes('dshmAssistant!==null?__DSHM_NATIVE_ASSISTANT_EMPTY_NAV:s.navigation.items()'), 'mode must clear navigation');
  assert.ok(viewOnce.includes('[groupedEntries,order,dshmAssistant]'), 'entries deps must include the mode selection');
  assert.ok(viewOnce.includes(FLOW_MARKER), 'flow tag marker must be present');
  assert.equal(viewOnce.split(FLOW_MARKER).length - 1, 1, 'flow tag must be declared exactly once');
  assert.ok(viewOnce.includes('"data-dshm-native-assistant-render":dshmAssistant.target.messageId'),
    'flow tag must address the verified message id');
  assert.ok(viewOnce.includes('"data-dshm-assistant-session-id":sessionId'),
    'flow tag must carry the target session id');
  assert.ok(viewOnce.includes(FLOW_ANCHOR), 'the stock data-chat-flow prop must stay byte-identical');
  assert.ok(viewOnce.indexOf(FLOW_ANCHOR) < viewOnce.indexOf(FLOW_SPREAD),
    'the stock flow prop must precede the added attributes');
  assert.equal(nativePluginAssistantActionsViewSource(viewOnce), viewOnce, 'view patch must be idempotent');

  // 已部署的两代 helper/view hook 都必须原位升级到当前片段。
  const previousViewOnce = viewOnce
    .replace(HELPER_BLOCK, () => HELPER_V2)
    .replace(VIEW_HOOK, () => VIEW_HOOK_V2);
  assert.notEqual(previousViewOnce, viewOnce, 'V2 view fixture must differ from the current tree');
  assert.equal(nativePluginAssistantActionsViewSource(previousViewOnce), viewOnce,
    'V2 helper + view hook must upgrade in place');
  const legacyViewOnce = viewOnce
    .replace(HELPER_BLOCK, () => HELPER_V1)
    .replace(VIEW_HOOK, () => LEGACY_VIEW_HOOK);
  assert.notEqual(legacyViewOnce, viewOnce, 'V1 view fixture must differ from the current tree');
  assert.equal(nativePluginAssistantActionsViewSource(legacyViewOnce), viewOnce,
    'V1 helper + view hook must upgrade in place');
  assert.throws(
    () => nativePluginAssistantActionsViewSource(`${HELPER_MARKER}function OtherView(){${ENTRIES_HEAD}${NAV_ANCHOR}}`),
    /previous snippet changed/, 'unknown helper layout must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsViewSource(viewOnce.replace(VIEW_MODE_CHECK, 'if(false)return null;')),
    /previous snippet changed/, 'unknown view hook must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsViewSource(`${HELPER_BLOCK}function OtherView(){${LEGACY_VIEW_HOOK}}`),
    /not inside ChatView/, 'previous view hook outside ChatView must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsViewSource(`${viewOnce}${VIEW_HOOK}`),
    /hits=2/, 'duplicate current view hook must fail loud',
  );

  assert.throws(
    () => nativePluginAssistantActionsViewSource(viewFixture.replace('grouped(`chat`)', 'grouped(`other`)')),
    /hits=0/, 'changed entries anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsViewSource(viewFixture + viewFixture),
    /hits=2/, 'duplicate ChatView anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsViewSource(
      viewFixture.replace('mergeTurnRailItems(turnNavigationItems,turnOutline)', 'mergeRail(turnNavigationItems,turnOutline)'),
    ),
    /hits=0/, 'changed rail anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsViewSource(
      `${HELPER_BLOCK}function OtherView(){${ENTRIES_HEAD}${NAV_ANCHOR}}`,
    ),
    /not inside ChatView/, 'entries anchor outside ChatView must fail loud',
  );

  // ── ② Tail：只加单模式分支、常规守卫逐字保留、幂等、fail-loud ─────────────
  const tailOnce = nativePluginAssistantActionsTailSource(tailFixture);
  assert.notEqual(tailOnce, tailFixture, 'tail anchor must be rewritten');
  assert.ok(tailOnce.includes(TAIL_MARKER), 'tail marker must be present');
  assert.equal(tailOnce.split(TAIL_MARKER).length - 1, 1, 'tail branch must be declared exactly once');
  assert.ok(tailOnce.includes('"data-dshm-native-assistant-actions":dshmId'), 'real message id must be the only attribute source');
  assert.ok(tailOnce.includes('"data-dshm-assistant-session-id":sessionId'), 'target session must be the second attribute');
  assert.ok(tailOnce.includes('sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'), 'wrong session must be rejected');
  assert.ok(tailOnce.includes('usePerformanceUsage,sessionId}){'), 'standard props must gain sessionId at the unique signature');
  assert.equal(tailOnce.split(TAIL_SESSION_MARKER).length - 1, 1, 'session marker must be declared exactly once');
  assert.equal(tailOnce.split('usePerformanceUsage,sessionId}){').length - 1, 1, 'sessionId must be destructured once');
  assert.ok(tailOnce.includes(TURNTAIL_GUARD_ANCHOR), 'stock closing guard must stay byte-identical');
  assert.ok(tailOnce.indexOf(TAIL_MARKER) < tailOnce.indexOf(TURNTAIL_GUARD_ANCHOR), 'mode branch must run before the stock guard');
  assert.equal(nativePluginAssistantActionsTailSource(tailOnce), tailOnce, 'tail patch must be idempotent');

  // 轮次尾部与消息动作同一张卡：`tail` 是 stock 已经算好的 turnTail 节点，必须一起投影。
  assert.ok(
    tailOnce.includes('children:[tail,renderSlot(' + q('conversation.chat.assistant-actions') + ',{messageId:dshmId})]'),
    'the turn tail must share the original card with the message actions',
  );
  const v2TailFixture = tailFixture.replace(
    TURNTAIL_GUARD_ANCHOR, () => TAIL_HOOK_V2 + TURNTAIL_GUARD_ANCHOR,
  );
  assert.equal(nativePluginAssistantActionsTailSource(v2TailFixture), tailOnce,
    'an actions-only card must upgrade in place to include the turn tail');

  // 上一版 tail 只认 assistant-actions、直接读全局模式；仍须原位升级到当前 TAIL_HOOK。
  const legacyTailHook = TAIL_MARKER + 'const dshmMode=' + SURFACE_MODE_GLOBAL + ';'
    + 'if(dshmMode===' + q('assistant-actions')
    + '&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__){'
    + 'return (0,react_jsx_runtime.jsx)(' + q('div')
    + ',{"data-dshm-native-assistant-actions":dshmId,'
    + '"data-dshm-assistant-session-id":sessionId,'
    + 'children:renderSlot(' + q('conversation.chat.assistant-actions') + ',{messageId:dshmId})})'
    + '}';
  const legacyTailFixture = tailFixture.replace(
    TURNTAIL_GUARD_ANCHOR, () => legacyTailHook + TURNTAIL_GUARD_ANCHOR,
  );
  assert.equal(nativePluginAssistantActionsTailSource(legacyTailFixture), tailOnce,
    'previous assistant-actions-only tail must upgrade in place');
  assert.throws(
    () => nativePluginAssistantActionsTailSource(
      tailFixture.replace(TURNTAIL_GUARD_ANCHOR, () => `${TAIL_MARKER}unknown${TURNTAIL_GUARD_ANCHOR}`),
    ),
    /previous snippet changed/, 'unknown tail injection must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsTailSource(tailFixture.replace('if(closing===null)', 'if(closing!==null)')),
    /hits=0/, 'changed tail anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsTailSource(tailFixture.replace('usePerformanceUsage', 'usePermission')),
    /hits=0/, 'changed TurnTailNodeView signature must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsTailSource(tailFixture + tailFixture),
    /hits=2/, 'duplicate tail anchor must fail loud',
  );
  assert.throws(
    () => nativePluginAssistantActionsTailSource(`function OtherNodeView(){${TURNTAIL_GUARD_ANCHOR}null}`),
    /not inside TurnTailNodeView/, 'tail anchor outside TurnTailNodeView must fail loud',
  );

  // 一处失败不得留下另一处已改但未写盘的半成品：整棵 transform 抛错即全丢。
  assert.throws(
    () => nativePluginAssistantActionsSource(tailFixture + viewFixture.replace('grouped(`chat`)', 'grouped(`other`)')),
    /hits=0/, 'combined transform must surface partial failure',
  );

  // ── ③ 选择纯函数：唯一 tail、messageId / seq 精确、窗口边界 ───────────────
  const runtime = new Function(`${SELECTION_BODY}${STATUS_BODY}${ERROR_BODY}
    return { select: __dshmNativeAssistantSelection, status: __dshmNativeAssistantActionsStatus,
      error: __dshmNativeAssistantActionsError };`)();
  const target = { messageId: 'msg-1', turn: 3, seq: 9 };

  let selected = runtime.select(makeSnapshot({ tails: [tailNode()] }), target);
  assert.equal(selected.state, 'ok', 'exact messageId + node seq must be selected');
  assert.equal(selected.valid, true, 'a well-formed target must be marked valid');
  assert.deepEqual(selected.entries, [{ kind: 'node', key: 'tail-0' }], 'selection must yield exactly one flow entry');

  selected = runtime.select(makeSnapshot({ tails: [tailNode({ nodeSeq: 8, endSeq: 9 })] }), target);
  assert.equal(selected.state, 'ok', 'actual end seq must also be accepted');

  selected = runtime.select(makeSnapshot({ tails: [tailNode({ messageId: 'msg-2' })] }), target);
  assert.equal(selected.state, 'stale', 'wrong messageId must be stale');
  assert.equal(selected.reason, 'tail', 'a mismatched turn tail must be a tail miss');

  selected = runtime.select(makeSnapshot({ tails: [tailNode({ nodeSeq: 8, endSeq: 8 })] }), target);
  assert.equal(selected.state, 'stale', 'wrong node and end seq must be stale');

  selected = runtime.select(makeSnapshot({ tails: [tailNode(), tailNode()] }), target);
  assert.equal(selected.state, 'stale', 'duplicate turn-tails must be stale');
  assert.equal(selected.reason, 'tail', 'duplicate tails must be a tail miss');

  selected = runtime.select(makeSnapshot({ tails: [], firstSeq: 20, lastSeq: 30 }), target);
  assert.equal(selected.state, 'pending', 'target before the loaded window must stay pending');
  assert.equal(selected.needsOlder, true, 'pending must advertise the older window');
  assert.equal(selected.reason, '', 'pending is not a conclusion yet');

  selected = runtime.select(makeSnapshot({ tails: [], firstSeq: 1, lastSeq: 10 }), target);
  assert.equal(selected.state, 'stale', 'target inside the loaded window but absent must be stale');
  assert.equal(selected.reason, 'window', 'a window miss must wait for confirmation before reporting');

  selected = runtime.select(makeSnapshot({ tails: [] }), { messageId: '', turn: 3, seq: 9 });
  assert.equal(selected.state, 'pending', 'invalid target must never resolve');
  assert.equal(selected.valid, false, 'invalid target must not be marked valid');
  assert.deepEqual(selected.entries, [], 'invalid target must never yield entries');

  // ── ③b assistant-render：已验证 tail 内只选唯一 settled assistant-step ─────
  // 原 stock 响应 entry 不变：不传 mode 时仍只给 turn-tail。
  selected = runtime.select(makeSnapshot({
    tails: [tailNode()], assistants: [assistantNode()],
  }), target);
  assert.equal(selected.state, 'ok', 'stock mode must still resolve the unique tail');
  assert.deepEqual(selected.entries, [{ kind: 'node', key: 'tail-0' }],
    'the original stock response entry must stay the turn tail');

  selected = runtime.select(makeSnapshot({
    tails: [tailNode()], assistants: [assistantNode()],
  }), target, 'assistant-render');
  assert.equal(selected.state, 'ok', 'assistant-render must resolve the settled assistant-step');
  assert.deepEqual(selected.entries, [{ kind: 'node', key: 'assistant-0', groupPart: 'response' }],
    'assistant-render must yield one assistant entry with groupPart response');
  assert.equal(selected.tailKey, 'tail-0', 'the closing tail must still be validated');
  assert.equal(selected.assistantKey, 'assistant-0', 'the resolved assistant key must be reported');

  selected = runtime.select(makeSnapshot({
    tails: [tailNode()], assistants: [assistantNode({ messageId: 'msg-2' })],
  }), target, 'assistant-render');
  assert.equal(selected.state, 'stale', 'a wrong assistant message must be stale');
  assert.equal(selected.reason, 'assistant', 'a wrong assistant message is an assistant miss');

  selected = runtime.select(makeSnapshot({
    tails: [tailNode()], assistants: [assistantNode({ seq: 8 })],
  }), target, 'assistant-render');
  assert.equal(selected.state, 'stale', 'an assistant seq that misses the closing seq must be stale');
  assert.equal(selected.reason, 'assistant', 'a wrong assistant seq is an assistant miss');

  selected = runtime.select(makeSnapshot({
    tails: [tailNode()], assistants: [assistantNode({ status: 'streaming' })],
  }), target, 'assistant-render');
  assert.equal(selected.state, 'stale', 'a non-settled assistant-step must not be selected');

  selected = runtime.select(makeSnapshot({
    tails: [tailNode()], assistants: [assistantNode({ kind: 'turn-process' })],
  }), target, 'assistant-render');
  assert.equal(selected.state, 'stale', 'only assistant-step nodes may be selected');

  selected = runtime.select(makeSnapshot({
    tails: [tailNode()], assistants: [assistantNode(), assistantNode()],
  }), target, 'assistant-render');
  assert.equal(selected.state, 'stale', 'multiple matching assistant-steps must be stale');
  assert.equal(selected.reason, 'assistant', 'ambiguity must be an assistant miss');

  selected = runtime.select(makeSnapshot({
    turn: 4, tails: [tailNode()], assistants: [assistantNode()],
  }), target, 'assistant-render');
  assert.equal(selected.state, 'stale', 'a wrong turn must not resolve an assistant');

  selected = runtime.select(makeSnapshot({
    tails: [tailNode({ messageId: 'msg-2' })], assistants: [assistantNode()],
  }), target, 'assistant-render');
  assert.equal(selected.state, 'stale', 'a mismatched tail must win before assistant selection');
  assert.equal(selected.reason, 'tail', 'the stock tail validation must still come first');

  // ── ④ 错误映射：只在会话确认后判 stale；tail 不符与 history 失败各自优先 ────
  const okSel = { state: 'ok', valid: true, reason: '' };
  const pendingSel = { state: 'pending', valid: true, needsOlder: true, reason: '' };
  const windowSel = { state: 'stale', valid: true, needsOlder: false, reason: 'window' };
  const tailSel = { state: 'stale', valid: true, needsOlder: false, reason: 'tail' };
  const assistantSel = { state: 'stale', valid: true, needsOlder: false, reason: 'assistant' };

  assert.equal(runtime.error(okSel, {}), '', 'ok must report no error');
  assert.equal(runtime.error(pendingSel, { started: true, failed: false }, false),
    '', 'an unconfirmed miss must not fail yet');
  assert.equal(runtime.error(pendingSel, { started: true, failed: false }, true),
    'assistant-actions-stale', 'a confirmed miss after the page read must be stale');
  assert.equal(runtime.error(windowSel, { started: true }, false),
    '', 'a window miss before confirmation must not be stale yet');
  assert.equal(runtime.error(windowSel, { started: true }, true), 'assistant-actions-stale',
    'a confirmed window miss must be stale');
  assert.equal(runtime.error(tailSel, {}, false), 'assistant-actions-stale',
    'a mismatched turn tail is stale without any further paging');
  assert.equal(runtime.error(assistantSel, {}, false), 'assistant-actions-stale',
    'a missing or ambiguous assistant is stale without any further paging');
  assert.equal(runtime.error(okSel, { failed: true }, true),
    'assistant-actions-history-failed', 'history failure must win');
  assert.equal(runtime.error({ state: 'pending', valid: false }, { failed: true }, true),
    '', 'an invalid target must never report, even after a failure');

  const savedStatus = globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__;
  try {
    let seen = null;
    globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__ = (...args) => { seen = args; };
    runtime.status('session-1', 'msg-1', 'assistant-actions-stale');
    assert.deepEqual(seen, ['session-1', 'msg-1', 'assistant-actions-stale'], 'status must be forwarded verbatim');
    globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__ = () => { throw new Error('boom'); };
    assert.doesNotThrow(() => runtime.status('session-1', 'msg-1', ''), 'throwing status must be swallowed');
    delete globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__;
    assert.doesNotThrow(() => runtime.status('session-1', 'msg-1', ''), 'missing status must be a no-op');
  } finally {
    if (savedStatus === undefined) delete globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__;
    else globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__ = savedStatus;
  }

  // ── ④b flow div：只在 assistant-render + ok 时展开两个属性，其它输出 {} ────
  const savedFlowMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  try {
    const flowValue = new Function('dshmAssistant', 'sessionId',
      `${MODE_BODY}return ${FLOW_VALUE};`);

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'assistant-render';
    assert.deepEqual(flowValue({ state: 'ok', target: { messageId: 'msg-1' } }, 'session-1'), {
      'data-dshm-native-assistant-render': 'msg-1',
      'data-dshm-assistant-session-id': 'session-1',
    }, 'assistant-render with one verified answer must tag the flow div');
    assert.deepEqual(flowValue({ state: 'stale', target: { messageId: 'msg-1' } }, 'session-1'), {},
      'assistant-render must not tag an unverified answer');
    assert.deepEqual(flowValue(null, 'session-1'), {},
      'assistant-render must not tag without a selection');
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'assistant-actions';
    assert.deepEqual(flowValue({ state: 'ok', target: { messageId: 'msg-1' } }, 'session-1'), {},
      'old assistant-actions mode must never tag the flow div');
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings';
    assert.deepEqual(flowValue({ state: 'ok', target: { messageId: 'msg-1' } }, 'session-1'), {},
      'ordinary ChatView must never tag the flow div');
  } finally {
    if (savedFlowMode === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = savedFlowMode;
  }

  // ── ⑤ TurnTail 运行分支：一个容器里同时装 stock 的 tail 与消息动作 ──────────
  const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedTarget = globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
  const savedSession = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
  const savedCard = globalThis.__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__;
  try {
    const calls = [];
    const jsx = (tag, props) => ({ tag, props });
    const renderSlot = (...args) => { calls.push(args); return 'stock-actions'; };
    const run = new Function('data', 'sessionId', 'renderSlot', 'react_jsx_runtime',
      `${MODE_BODY}return ()=>{const tail='stock-tail';${TAIL_HOOK}return 'fallthrough'};`);

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'assistant-actions';
    globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = target;
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'session-1';
    const node = tailNode();
    const rendered = run(node.data, 'session-1', renderSlot, { jsx })();
    assert.deepEqual(rendered, {
      tag: 'div',
      props: {
        'data-dshm-native-assistant-actions': 'msg-1',
        'data-dshm-assistant-session-id': 'session-1',
        children: ['stock-tail', 'stock-actions'],
      },
    }, 'mode must output the stock turn tail next to the stock-bound actions');
    assert.deepEqual(calls, [['conversation.chat.assistant-actions', { messageId: 'msg-1' }]],
      'stock slot must receive the exact name and messageId');
    assert.equal(rendered.props.children[0], 'stock-tail',
      'the turn tail must be the stock-rendered node, not a second slot call');

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings';
    assert.equal(run(node.data, 'session-1', renderSlot, { jsx })(), 'fallthrough', 'ordinary mode must keep the stock subtree');
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'assistant-actions';
    assert.equal(run(node.data, 'session-2', renderSlot, { jsx })(), 'fallthrough', 'other session must keep the stock subtree');
    assert.equal(run(node.data, undefined, renderSlot, { jsx })(), 'fallthrough', 'missing session must keep the stock subtree');
    globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = { messageId: 'other', turn: 3, seq: 9 };
    assert.equal(run(node.data, 'session-1', renderSlot, { jsx })(), 'fallthrough', 'other message must keep the stock subtree');

    const runCard = new Function('data', 'sessionId', 'renderSlot', 'react_jsx_runtime',
      `${MODE_BODY}return ()=>{const tail='stock-tail';${TAIL_HOOK}return 'fallthrough'};`);
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'action-card';
    globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = target;
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'session-1';
    globalThis.__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__ = 'card-1';
    assert.deepEqual(runCard(node.data, 'session-1', renderSlot, { jsx })(), {
      tag: 'section',
      props: {
        'data-dshm-native-action-card-turn': 'card-1',
        'data-dshm-native-plugin-session': 'session-1',
        children: 'stock-tail',
      },
    }, 'action-card mode must wrap the exact target tail');
    assert.equal(runCard({ ...node.data, turn: 4 }, 'session-1', renderSlot, { jsx })(), null,
      'action-card mode must reject another turn');
    assert.equal(runCard({ ...node.data, seq: 8 }, 'session-1', renderSlot, { jsx })(), null,
      'action-card mode must reject another seq');
    assert.equal(runCard(node.data, 'session-2', renderSlot, { jsx })(), null,
      'action-card mode must reject another session');
    delete globalThis.__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__;
    assert.equal(runCard(node.data, 'session-1', renderSlot, { jsx })(), null,
      'action-card mode must refuse to render without a card id');
  } finally {
    if (savedMode === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = savedMode;
    if (savedTarget === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
    else globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = savedTarget;
    if (savedSession === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = savedSession;
    if (savedCard === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__;
    else globalThis.__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__ = savedCard;
  }

  // ── ⑥ View 契约：会话门 + 常量空导航 ─────────────────────────────────────
  assert.ok(viewOnce.includes('const dshmSession=useSession(s=>'),
    'view must subscribe to the session unconditionally');
  assert.ok(viewOnce.includes('openState===`open`'), 'paging must wait for an open session');
  assert.ok(viewOnce.includes('hasMore!==true'), 'paging must wait for hasMore');
  assert.ok(viewOnce.includes('loadingOlder===true'), 'paging must wait for the older read to settle');
  assert.ok(viewOnce.includes('__DSHM_NATIVE_ASSISTANT_EMPTY_NAV'),
    'navigation must reuse the constant empty array');
  assert.ok(!viewOnce.includes('?[]:s.navigation.items()'),
    'navigation must not allocate a new empty array per read');

  // ── ⑦ 装载门：closed 不翻页、open 每 mount 至多一次、确认后 stale ───────────
  const savedLoadMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedLoadTarget = globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
  const savedLoadSession = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
  const savedLoadStatus = globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__;
  try {
    const makeDriver = () => {
      const refs = [];
      const loads = [];
      const statuses = [];
      const render = (snapshot, session, loader) => {
        let refIndex = 0;
        const effects = [];
        const fakeReact = {
          useMemo: (factory) => factory(),
          useRef: (value) => {
            if (refIndex === refs.length) refs.push({ current: value });
            return refs[refIndex++];
          },
          useEffect: (fn) => { effects.push(fn); },
        };
        const loadThrough = loader ?? ((seq) => { loads.push(seq); return Promise.resolve(); });
        const run = new Function('useChat', 'useSession', 'react', 'loadThrough', 'sessionId',
          `${MODE_BODY}${SELECTION_BODY}${STATUS_BODY}${ERROR_BODY}${VIEW_HOOK}return null;`);
        run((selector) => selector(snapshot), (selector) => selector(session),
          fakeReact, loadThrough, 'session-1');
        for (const effect of effects) effect();
      };
      return { render, loads, statuses };
    };
    const lastStatus = (driver) => (driver.statuses.length === 0
      ? undefined : driver.statuses[driver.statuses.length - 1][2]);
    const early = makeSnapshot({ tails: [], firstSeq: 20, lastSeq: 30 });
    const open = { openState: 'open', hasMore: true, loadingOlder: false };

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'assistant-actions';
    globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = target;
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'session-1';

    const closedDriver = makeDriver();
    globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__ = (...args) => closedDriver.statuses.push(args);
    closedDriver.render(early, { openState: 'closed', hasMore: true, loadingOlder: false });
    assert.equal(closedDriver.loads.length, 0, 'a closed session must not page');
    closedDriver.render(early, open);
    assert.deepEqual(closedDriver.loads, [9], 'an open session must page once at the target seq');
    closedDriver.render(early, open);
    assert.equal(closedDriver.loads.length, 1, 'one page request per mount');

    const exhaustedDriver = makeDriver();
    globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__ = (...args) => exhaustedDriver.statuses.push(args);
    exhaustedDriver.render(early, { openState: 'open', hasMore: false, loadingOlder: false });
    assert.equal(exhaustedDriver.loads.length, 0, 'no paging is possible without hasMore');
    assert.equal(lastStatus(exhaustedDriver), 'assistant-actions-stale',
      'a miss at the end of history must report stale');

    const mismatchDriver = makeDriver();
    globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__ = (...args) => mismatchDriver.statuses.push(args);
    mismatchDriver.render(makeSnapshot({ tails: [tailNode({ messageId: 'other' })] }), open);
    assert.equal(mismatchDriver.loads.length, 0, 'a mismatched tail must not page');
    assert.equal(lastStatus(mismatchDriver), 'assistant-actions-stale',
      'a mismatched tail must report stale');

    const settledDriver = makeDriver();
    globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__ = (...args) => settledDriver.statuses.push(args);
    settledDriver.render(early, open);
    settledDriver.render(early, { ...open, loadingOlder: true });
    settledDriver.render(makeSnapshot({ tails: [], firstSeq: 5, lastSeq: 30 }), open);
    assert.equal(settledDriver.loads.length, 1, 'a settled reload must not page twice');
    assert.equal(lastStatus(settledDriver), 'assistant-actions-stale',
      'a fresh snapshot after the read that still misses must report stale');

    const failedDriver = makeDriver();
    globalThis.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__ = (...args) => failedDriver.statuses.push(args);
    failedDriver.render(early, open, () => { throw new Error('boom'); });
    assert.equal(lastStatus(failedDriver), 'assistant-actions-history-failed',
      'a throwing page read must keep the history failure');
  } finally {
    const restore = (key, value) => {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    };
    restore('__DSHM_NATIVE_PLUGIN_SURFACE_MODE__', savedLoadMode);
    restore('__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__', savedLoadTarget);
    restore('__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__', savedLoadSession);
    restore('__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__', savedLoadStatus);
  }

  // ── ⑧ user-before 的链渲染容错（上游 key=`user` 没在 inject 里兜底）────────
  {
    const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    const savedTarget = globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
    const savedSession = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
    const restore = (key, value) => {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    };
    try {
      globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = { messageId: 'u1', seq: 7 };
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 's1';
      const element = (type, props) => ({ type, props });
      const runtime = { jsx: element, jsxs: element };
      let binding = null;
      let mounted = 0;
      const cleanups = [];
      let seatMode = 'user-before';
      const seat = createUserSeat({
        createContext: () => ({ Provider: 'provider' }),
        useContext: () => binding,
        useState: () => [mounted, fn => { mounted = fn(mounted); }],
        useMemo: fn => fn(),
        useLayoutEffect: fn => { const cleanup = fn(); if (cleanup) cleanups.push(cleanup); },
      }, runtime, () => seatMode);
      /*
       * 注入片段只到 `if` 块收尾为止：它替换的锚点只是 stock 函数的**前缀**，
       * 函数体的右花括号由 stock 余下代码提供。单测里要自己补一个右花括号才能成函数。
       */
      const viewFor = (hook, mode = 'user-before') => new Function(
        '__dshmNativeAssistantSurfaceMode', 'react_jsx_runtime', '__dshmUserSeat',
        '__dshmNativeUserParts', '__dshmNativeUserFacts',
        hook.slice(USER_BEFORE_MARKER.length) + '\n}\nreturn UserMessageNodeView;',
      )(() => mode, runtime, seat,
        (content) => {
          const text = [];
          const attachments = [];
          const extraBlocks = [];
          for (const block of content ?? []) {
            if (block && block.type === 'text' && typeof block.text === 'string') text.push(block.text);
            else if (block && block.type === 'image' && block.attachment !== undefined) {
              attachments.push({ type: 'image', image: { attachment: block.attachment } });
            } else if (block && block.type === 'file' && block.attachment !== undefined) {
              attachments.push({ type: 'file', file: block.attachment });
            } else extraBlocks.push(block);
          }
          return { text: text.join(''), attachments, extraBlocks };
        },
        (data) => ({
          ...(Array.isArray(data?.referenceLabels) ? { sessionLabels: data.referenceLabels } : {}),
          ...(Array.isArray(data?.skillNames) ? { skillNames: data.skillNames } : {}),
        }));
      const node = {
        kind: 'user',
        data: {
          messageId: 'u1', seq: 7, source: 'qa',
          content: [
            { type: 'text', text: 'hello' },
            { type: 'image', attachment: { id: 'a1' } },
            { type: 'image', attachment: { id: 'a2' } },
            { type: 'file', attachment: { name: 'f.txt' } },
          ],
        },
      };

      const beforeView = viewFor(USER_BEFORE_HOOK);
      const calls = [];
      const renderChain = (key, owner, opts) => {
        calls.push({ key, owner, opts });
        return 'chain';
      };
      const beforeSeat = seat.wrap(node, 's1', () => assert.fail('list renderer used'), 'winner', renderChain);
      const body = () => beforeSeat.type(beforeSeat.props).props.children;
      const [wrappedProvider, initial] = body();
      assert.equal(wrappedProvider.props.children, 'winner');
      assert.equal(initial.props.children, null);
      binding = wrappedProvider.props.value;
      const witness = beforeView({ node, sessionId: 's1' });
      witness.type(witness.props);
      const rendered = body()[1];
      assert.equal(rendered.props['data-dshm-native-user-before'], 'u1');
      assert.equal(rendered.props.children, 'chain');
      assert.deepEqual(calls, [{ key: 'conversation.chat.user.before', owner: { source: 'qa', kind: 'user' },
        opts: { fallback: null } }]);
      const fake = beforeView({ node, sessionId: 's1', renderSlotChain: () => assert.fail('borrowed chain') });
      fake.type(fake.props);
      assert.equal(body()[1].props.children, null, 'duplicate witness must revoke the chain');
      for (const dispose of cleanups.splice(0)) dispose();
      assert.equal(body()[1].props.children, null, 'unmount must revoke the chain');
      assert.equal(seat.wrap(node, 's2', renderChain, null, renderChain), null);
      seatMode = 'user-actions';

      /* 变异体：上一版无守卫的整段单调用 ⇒ 必须重演 TypeError。 */
      assert.throws(
        () => viewFor(USER_BEFORE_HOOK_V4_UNGUARDED)({ node, sessionId: 's1' }),
        /renderSlotChain is not a function/,
        'the pre-guard hook must be the mutant that fails',
      );

      /* 子槽族：每项都只调自己的原版槽，且四重门（模式 / 消息 / seq / 会话）缺一不可。 */
      const slotCalls = [];
      const factoryCalls = [];
      const slotRender = (key, owner, opts) => {
        slotCalls.push({ key, owner, opts });
        return 'slot:' + key;
      };
      const factoryRender = (key, owner, opts) => {
        factoryCalls.push({ key, owner, opts });
        return 'factory:' + key;
      };

      const images = viewFor(USER_BEFORE_HOOK, 'user-images')({
        node, sessionId: 's1', loadImage: 'loader', renderSlot: slotRender,
      });
      assert.equal(images.props['data-dshm-native-user-images'], 'u1');
      assert.deepEqual(slotCalls.map((call) => call.key),
        ['conversation.chat.user.images', 'conversation.chat.user.images']);
      assert.equal(slotCalls[0].owner.images[0].attachment.id, 'a1');
      assert.equal(slotCalls[0].owner.align, 'end');
      assert.equal(slotCalls[0].owner.compact, true, 'multi-attachment rows must stay compact');
      assert.equal(images.props.children.length, 2, 'only image attachments may produce rows');

      const content = viewFor(USER_BEFORE_HOOK, 'user-content')({
        node, sessionId: 's1', loadImage: 'loader', renderFactorySlot: factoryRender,
      });
      assert.equal(content.props['data-dshm-native-user-content'], 'u1');
      assert.equal(factoryCalls[0].key, 'conversation.chat.user.content');
      assert.equal(factoryCalls[0].owner.content.text, 'hello');
      assert.equal(factoryCalls[0].owner.content.attachments.length, 3,
        'the prepared stack must keep the original attachment order');
      assert.equal(factoryCalls[0].owner.loadImage, 'loader');

      const text = viewFor(USER_BEFORE_HOOK, 'user-text')({
        node, sessionId: 's1', renderFactorySlot: factoryRender,
      });
      assert.equal(text.props['data-dshm-native-user-text'], 'u1');
      assert.equal(factoryCalls[1].key, 'conversation.user.text');
      assert.equal(factoryCalls[1].owner.text, 'hello');

      const textNode = viewFor(USER_BEFORE_HOOK, 'user-text-node')({
        node, sessionId: 's1', renderFactorySlot: factoryRender,
      });
      assert.equal(textNode.props['data-dshm-native-user-text-node'], 'u1',
        'the node slot must have its own marker');

      assert.equal(viewFor(USER_BEFORE_HOOK, 'user-text')({ node, sessionId: 's2', renderFactorySlot: factoryRender }),
        null, 'another session must not leak the user text');
      assert.equal(viewFor(USER_BEFORE_HOOK, 'user-text')({
        node: { ...node, data: { ...node.data, messageId: 'u2' } }, sessionId: 's1', renderFactorySlot: factoryRender,
      }), null, 'another message must not leak the user text');
      assert.equal(viewFor(USER_BEFORE_HOOK, 'user-text')({
        node: { ...node, data: { ...node.data, seq: 8 } }, sessionId: 's1', renderFactorySlot: factoryRender,
      }), null, 'another seq must not leak the user text');

      /* 变异体：把模式门改成恒真 ⇒ 普通模式也会去渲染子槽，必须被断言抓住。 */
      const action = viewFor(USER_BEFORE_HOOK, 'user-actions');
      const outer = seat.wrap(node, 's1', slotRender, 'winner');
      const render = () => outer.type(outer.props).props.children;
      const [provider, empty] = render();
      assert.equal(empty, null);
      assert.equal(provider.props.children, 'winner');
      binding = provider.props.value;
      const wrapped = action({ node, sessionId: 's1' });
      wrapped.type(wrapped.props);
      const extra = render()[1];
      assert.equal(extra.props['data-dshm-native-user-actions'], 'u1');
      assert.equal(slotCalls.at(-1).key, 'conversation.chat.user-actions');
      assert.deepEqual(slotCalls.at(-1).owner, { messageId: 'u1' });
      const forwarded = action({ node, sessionId: 's1', renderSlot: () => assert.fail('wrapper renderer used') });
      forwarded.type(forwarded.props);
      assert.equal(render()[1], null, 'duplicate stock views must not create duplicate actions');
      for (const dispose of cleanups) dispose();
      assert.equal(render()[1], null, 'unmount must revoke the user action');
      assert.equal(seat.wrap(node, 's2', slotRender, 'winner'), null);
      assert.equal(seat.wrap(node, 's1', undefined, 'winner'), null);
      assert.equal(seat.wrap({ ...node, data: { ...node.data, seq: 8 } }, 's1', slotRender, 'winner'), null);
      assert.equal(action({ node, sessionId: 's2', renderSlot: slotRender }), null);
      assert.equal(action({ node: { ...node, kind: 'steering' }, sessionId: 's1', renderSlot: slotRender }), null);
      const unscoped = USER_BEFORE_HOOK.replace('if(' + USER_ACTIONS_MODE_GUARD + '){', 'if(true){');
      assert.notEqual(unscoped, USER_BEFORE_HOOK, 'the mode guard mutation anchor must exist');
      assert.notEqual(viewFor(unscoped, 'settings')({
        node, sessionId: 's1', renderFactorySlot: factoryRender,
      }), null, 'without the mode guard ordinary modes must stop falling through');
    } finally {
      restore('__DSHM_NATIVE_PLUGIN_SURFACE_MODE__', savedMode);
      restore('__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__', savedTarget);
      restore('__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__', savedSession);
    }
  }

  // ── ⑨ 钉住的树在场时只读核对（dist 被 gitignore，缺失即跳过）──────────────
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, nativePluginAssistantActionsFile);
    if (!existsSync(pinned)) {
      console.log('pinned assistant-actions: core tree absent (skipped)');
    } else {
      const source = readFileSync(pinned, 'utf8');
      const legacy = source.includes(HELPER_V2)
        || source.includes(HELPER_V1)
        || source.includes(VIEW_HOOK_V2)
        || source.includes(LEGACY_VIEW_HOOK)
        || (source.includes(TAIL_MARKER) && !source.includes(TAIL_HOOK));
      const patched = nativePluginAssistantActionsSource(source);
      if (legacy) {
        assert.notEqual(patched, source, 'pinned old tree must be upgraded in place');
        assert.ok(!patched.includes(HELPER_V2), 'pinned V2 helper must be gone');
        assert.ok(!patched.includes(HELPER_V1), 'pinned V1 helper must be gone');
        assert.ok(!patched.includes(VIEW_HOOK_V2), 'pinned V2 view hook must be gone');
        assert.ok(!patched.includes(LEGACY_VIEW_HOOK), 'pinned V1 view hook must be gone');
      }
      assert.ok(patched.includes(HELPER_BLOCK), 'pinned helper must be current');
      assert.ok(patched.includes(VIEW_HOOK), 'pinned view hook must be current');
      assert.ok(patched.includes(TAIL_HOOK), 'pinned tail must be current');
      for (const marker of [HELPER_MARKER, VIEW_MARKER, NAV_MARKER, RAIL_MARKER, TAIL_MARKER,
        TAIL_SESSION_MARKER, FLOW_MARKER]) {
        assert.equal(patched.split(marker).length - 1, 1, `pinned assistant-actions: ${marker} must appear once`);
      }
      assert.equal(nativePluginAssistantActionsSource(patched), patched, 'pinned transform must be idempotent');
      assert.ok(patched.includes(SEAT_RUNTIME) && patched.includes(USER_BEFORE_HOOK),
        'pinned user-before must use the validated ChatFlow chain');
      assert.ok(patched.includes(nativeNodeLaneHistoryHook));
      for (const legacyHook of [nativeNodeLaneHistoryHookV1, nativeNodeLaneHistoryHookV2]) {
        assert.equal(nativePluginAssistantActionsSource(patched.replace(nativeNodeLaneHistoryHook, () => legacyHook)), patched);
      }
      for (const wrong of [nativeNodeLaneHistoryHook + ' ', nativeNodeLaneHistoryHook.repeat(2)]) {
        assert.throws(() => nativePluginAssistantActionsSource(patched.replace(nativeNodeLaneHistoryHook,
          () => wrong)), /node-lane history anchor changed/);
      }
      console.log('pinned assistant-actions: anchors unique, old tree upgraded, transform idempotent');
    }
  }

  console.log('self-test: view selection + assistant-render single entry + flow tag + navigation + stock container + status protocol + user-before chain guard passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    console.error('usage: node tools/lib/native-plugin-assistant-actions.mjs --self-test');
    process.exitCode = 2;
  }
}
