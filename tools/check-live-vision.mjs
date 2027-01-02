#!/usr/bin/env node
/**
 * 门禁：DSHM 实时屏幕视觉（hostcore/app/dshm-live-vision.cjs，2026-12-25）。
 *
 * 覆盖两类会静默回归的问题：
 *   ① 纯函数契约：平台门控、回环/token 鉴权、token 估算与预算账本（预扣/校正/80% 降级/
 *      100% 暂停）、不可变 system 前缀、lane prompt 布局（观察 + ≤2 图 + 动态尾部）、
 *      模型图片能力与 reasoningEffort 选择、帧目录增量消费与 280 帧续接参数；
 *   ② 接线：main.js 在 companion 之后注册（仅 entry/desktop）；状态/控制端点鉴权、
 *      start/stop 骨架错误映射、probe 真实流式统计（假 llm）、不支持形态 supported:false。
 *
 * 用法：node tools/check-live-vision.mjs
 * 退出码：0 = 全通过；1 = 有失败（逐条打印）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const MODULE_PATH = join(ROOT, 'hostcore/app/dshm-live-vision.cjs');
const MAIN_PATH = join(ROOT, 'hostcore/app/main.js');

const failures = [];
let checks = 0;

function check(label, condition, detail) {
  checks += 1;
  if (condition) return true;
  failures.push(`${label}${detail === undefined ? '' : `（实际：${String(detail)}）`}`);
  return false;
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function fakeReq({ method = 'GET', url = '/', headers = {}, body = '' } = {}) {
  return {
    method,
    url,
    headers: { host: '127.0.0.1:3120', ...headers },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (body.length > 0) yield Buffer.from(body, 'utf8');
    },
  };
}

function fakeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(code, headers) { this.statusCode = code; this.headers = headers; },
    end(text) { this.body = text; },
  };
}

async function invoke(route, request) {
  const res = fakeRes();
  await route.handler(request, res);
  let json = null;
  try { json = JSON.parse(res.body || 'null'); } catch { json = null; }
  return { status: res.statusCode, json, raw: res.body };
}

const live = require(MODULE_PATH);

/* ————————————————————— ① 导出与纯函数 ————————————————————— */

check('模块导出 registerLiveVision 函数', typeof live.registerLiveVision === 'function');

const PURE_EXPORTS = [
  'liveVisionSupported', 'isLoopbackRequest', 'requestTokenFrom', 'constantTimeEqual',
  'readHostReady', 'readJsonBody', 'estimateTokens', 'estimateImageTokens', 'estimateRequestTokens',
  'createBudgetLedger', 'rollBudgetWindow', 'refreshBudgetFlags', 'budgetPrecharge', 'budgetSettle',
  'budgetRefund', 'budgetSnapshot', 'effectiveFps', 'usageTotalTokens', 'buildSystemPrompt', 'buildLaneMessages',
  'appendObservation', 'observationSnapshot', 'hasImageModality', 'pickReasoningEffort',
  'selectImageModelFromCatalog', 'frameSeqOf', 'listNewFrames', 'consumedFramePaths',
  'mediaTypeOfPath', 'percentile', 'createLiveState', 'createCuaRecordClient', 'createFramePump',
  'runProbe', 'resolveLiveModel',
];
for (const name of PURE_EXPORTS) {
  check(`纯函数导出存在：${name}`, typeof live[name] === 'function', typeof live[name]);
}
check('常量 SYSTEM_PROMPT_PREFIX 是字符串', typeof live.SYSTEM_PROMPT_PREFIX === 'string' && live.SYSTEM_PROMPT_PREFIX.length > 0);
check('常量 LANE_COUNT = 8', live.LANE_COUNT === 8, live.LANE_COUNT);
check('常量 MAX_LANE_IMAGES = 2', live.MAX_LANE_IMAGES === 2, live.MAX_LANE_IMAGES);
check('默认预算 minuteLimitEnabled=true / minute=120000 / session=1500000',
  live.BUDGET_DEFAULTS.minuteLimitEnabled === true
  && live.BUDGET_DEFAULTS.minuteLimit === 120000 && live.BUDGET_DEFAULTS.sessionLimit === 1500000,
  JSON.stringify(live.BUDGET_DEFAULTS));
check('录制上限 300 / 续接阈值 280',
  live.RECORD_MAX_FRAMES === 300 && live.RECORD_RESTART_AT === 280,
  `${live.RECORD_MAX_FRAMES}/${live.RECORD_RESTART_AT}`);
check('错误码集合包含契约里的 7 个域错误',
  ['unsupported', 'not_ready', 'no_frame', 'image_unsupported', 'budget_paused', 'record_failed', 'model_failed']
    .every((code) => live.LIVE_ERROR_CODES.includes(code)),
  JSON.stringify(live.LIVE_ERROR_CODES));

/* 平台门控：仅 (desktop 或 PC 模式) + entry */
check('desktop+entry 支持', live.liveVisionSupported({ DSHM_DEVICE_FORM: 'desktop', DSHM_ENTRY_MODULE: 'entry' }) === true);
check('PC 模式 + entry 支持', live.liveVisionSupported({ DSHM_PC_MODE: '1', DSHM_ENTRY_MODULE: 'entry' }) === true);
check('phone 不支持', live.liveVisionSupported({ DSHM_DEVICE_FORM: 'phone', DSHM_ENTRY_MODULE: 'entry' }) === false);
check('tablet 非 PC 模式不支持', live.liveVisionSupported({ DSHM_DEVICE_FORM: 'tablet', DSHM_ENTRY_MODULE: 'entry' }) === false);
check('非 entry 安装包不支持', live.liveVisionSupported({ DSHM_DEVICE_FORM: 'desktop', DSHM_ENTRY_MODULE: 'phone' }) === false);

/* 回环与 token */
const loopbackReq = fakeReq({ headers: {} });
check('回环请求判定通过', live.isLoopbackRequest(loopbackReq) === true);
check('非回环 host 拒绝', live.isLoopbackRequest(fakeReq({ headers: { host: '10.0.0.2:3120' } })) === false);
check('跨站标记拒绝', live.isLoopbackRequest(fakeReq({ headers: { 'sec-fetch-site': 'cross-site' } })) === false);
check('外来源拒绝', live.isLoopbackRequest(fakeReq({ headers: { origin: 'http://evil.test' } })) === false);
check('请求体取 x-dshm-token', live.requestTokenFrom(fakeReq({ headers: { 'x-dshm-token': 'abc' } })) === 'abc');
check('请求体取 query token', live.requestTokenFrom(fakeReq({ url: '/dshm-live/control?token=xyz' })) === 'xyz');
check('时序安全比较：相等为 true', live.constantTimeEqual('abcdef', 'abcdef') === true);
check('时序安全比较：不等为 false', live.constantTimeEqual('abcdef', 'abcdeg') === false);
check('时序安全比较：长度不同为 false', live.constantTimeEqual('abcdef', 'abcde') === false);
check('时序安全比较：空期望为 false', live.constantTimeEqual('', '') === false);

/* token 估算 */
check('文本估算随长度单调增', live.estimateTokens('屏幕上是设置页面') > live.estimateTokens('屏幕'));
check('图片估算随字节单调增', live.estimateImageTokens(4096) > live.estimateImageTokens(1024));
const est = live.estimateRequestTokens({ text: '描述一下屏幕', imageBytes: 8192, maxTokens: 120 });
check('请求估算 total = input + maxTokens',
  est.totalTokens === est.inputTokens + 120 && est.outputTokens === 120, JSON.stringify(est));
check('usageTotalTokens 兼容 totalTokens', live.usageTotalTokens({ totalTokens: 321 }) === 321);
check('usageTotalTokens 兼容 input/output', live.usageTotalTokens({ inputTokens: 100, outputTokens: 21 }) === 121);
check('usageTotalTokens 缺失为 0', live.usageTotalTokens(null) === 0);
{
  const refundLedger = live.createBudgetLedger({ now: 0 });
  live.budgetPrecharge(refundLedger, 500, 0);
  const refunded = live.budgetRefund(refundLedger, 500, 0);
  check('budgetRefund 退还尚未发出的预扣', refunded.refunded === 500 && refundLedger.usedMinute === 0
    && refundLedger.usedSession === 0, JSON.stringify({ refunded, used: refundLedger.usedMinute }));
}

/* 预算账本：预扣 + 80% 降级 + 100% 暂停 + usage 校正 + 分钟窗口 */
const ledger = live.createBudgetLedger({ now: 1000 });
check('预算初始不降级不暂停', ledger.degraded === false && ledger.paused === false);
const first = live.budgetPrecharge(ledger, 1000, 1000);
check('预扣被允许并记账', first.allowed === true && ledger.usedMinute === 1000, JSON.stringify(first));
const at80 = live.budgetPrecharge(ledger, 95000, 1100); // 累计 96000 = 80%
check('达到 80% 触发降级', at80.degraded === true && ledger.degraded === true, JSON.stringify(at80));
check('降级后有效 fps 压到 1', live.effectiveFps(5, ledger) === 1, live.effectiveFps(5, ledger));
const over = live.budgetPrecharge(ledger, 30000, 1200); // 累计 126000 > 120000
check('超过 100% 暂停', over.allowed === true && over.paused === true && ledger.paused === true, JSON.stringify(over));
check('暂停后拒绝继续预扣', live.budgetPrecharge(ledger, 10, 1300).allowed === false);
check('暂停后有效 fps 为 0', live.effectiveFps(2, ledger) === 0);
const settleLedger = live.createBudgetLedger({ now: 0 });
live.budgetPrecharge(settleLedger, 5000, 0);
const settled = live.budgetSettle(settleLedger, 5000, { totalTokens: 3000 }, 0);
check('usage 校正把预扣改成实际值',
  settled.applied === true && settleLedger.usedMinute === 3000 && settled.delta === -2000,
  JSON.stringify(settled));
const rolled = live.createBudgetLedger({ now: 0 });
live.budgetPrecharge(rolled, 100000, 0);
const rolledFlag = live.rollBudgetWindow(rolled, 70000);
check('分钟窗口滚动清空分钟用量',
  rolledFlag === true && rolled.usedMinute === 0 && rolled.usedSession === 100000,
  JSON.stringify(rolled));
const budgetView = live.budgetSnapshot(live.createBudgetLedger({ now: 0 }), 0);
check('预算快照字段齐全',
  ['minuteLimitEnabled', 'minuteLimit', 'sessionLimit', 'usedMinute', 'usedSession', 'degraded', 'paused'].every((key) => key in budgetView),
  JSON.stringify(budgetView));
check('预算默认开启每分钟限额', budgetView.minuteLimitEnabled === true, JSON.stringify(budgetView));
{
  const unlimitedMinute = live.createBudgetLedger({ now: 0, minuteLimitEnabled: false, minuteLimit: 1000, sessionLimit: 10000 });
  live.budgetPrecharge(unlimitedMinute, 5000, 0);
  check('关闭每分钟限额：分钟超限不降级/暂停',
    unlimitedMinute.usedMinute === 5000 && unlimitedMinute.degraded === false && unlimitedMinute.paused === false,
    JSON.stringify({ usedMinute: unlimitedMinute.usedMinute, degraded: unlimitedMinute.degraded, paused: unlimitedMinute.paused }));
  live.budgetPrecharge(unlimitedMinute, 3000, 0); // 本次 8000/10000 = 80%
  check('关闭每分钟限额：本次会话 80% 仍降级',
    unlimitedMinute.degraded === true && unlimitedMinute.paused === false,
    JSON.stringify({ usedSession: unlimitedMinute.usedSession, degraded: unlimitedMinute.degraded }));
  live.budgetPrecharge(unlimitedMinute, 3000, 0); // 本次 11000 > 10000
  check('关闭每分钟限额：本次会话超限仍暂停',
    unlimitedMinute.paused === true, JSON.stringify({ usedSession: unlimitedMinute.usedSession, paused: unlimitedMinute.paused }));
  const unlimitedView = live.budgetSnapshot(unlimitedMinute, 0);
  check('关闭每分钟限额反映在快照', unlimitedView.minuteLimitEnabled === false, JSON.stringify(unlimitedView));
}

/* 共享上下文：不可变 system 前缀 + lane 布局 */
const system = live.buildSystemPrompt();
check('system 前缀稳定（同一常量）', system === live.SYSTEM_PROMPT_PREFIX);
check('system 前缀含只读安全规则', system.includes('绝不执行点击') && system.includes('只输出简体中文'));
const frames3 = [
  { mediaType: 'image/jpeg', data: 'AAA' },
  { mediaType: 'image/jpeg', data: 'BBB' },
  { mediaType: 'image/jpeg', data: 'CCC' },
];
const built = live.buildLaneMessages({
  observations: [{ frameId: 1, text: '打开了设置页面' }, { frameId: 2, text: '停留在通用设置' }],
  frames: frames3,
  tailText: '现在发生了什么？',
});
check('lane 消息使用同一 system 前缀', built.system === system);
check('lane 消息只有一条 user 消息', built.messages.length === 1 && built.messages[0].role === 'user');
const blocks = built.messages[0].content;
check('图片块最多 2 个', blocks.filter((block) => block.type === 'image').length === 2,
  blocks.filter((block) => block.type === 'image').length);
check('图片块字段为 image/mediaType/data',
  blocks.filter((block) => block.type === 'image').every((block) => block.mediaType === 'image/jpeg' && typeof block.data === 'string'));
check('观察文本进入首个文本块', blocks[0].type === 'text' && blocks[0].text.includes('帧 1') && blocks[0].text.includes('帧 2'));
const attachmentBlock = live.buildLaneMessages({
  observations: [],
  frames: [{ mediaType: 'image/jpeg', data: 'AAAA', attachment: { attachmentId: 'sha256:abc', mediaType: 'image/jpeg', bytes: 4 } }],
  tailText: '现在是什么',
}).messages[0].content.find((block) => block.type === 'image');
check('真实核心附件引用：带 attachment 的帧输出 attachment 图块（不内联 base64）',
  attachmentBlock && attachmentBlock.type === 'image' && attachmentBlock.attachment
  && attachmentBlock.attachment.attachmentId === 'sha256:abc' && attachmentBlock.data === undefined,
  JSON.stringify(attachmentBlock));
check('动态尾部是最后一个块', blocks[blocks.length - 1].type === 'text' && blocks[blocks.length - 1].text === '现在发生了什么？');
const manyObs = Array.from({ length: 10 }, (_, index) => ({ frameId: index + 1, text: `观察${index + 1}` }));
const builtMany = live.buildLaneMessages({ observations: manyObs, frames: [] });
const obsText = builtMany.messages[0].content[0].text;
check('观察只带最近 K 条（不含最旧的）',
  !obsText.includes('观察1\n') && obsText.includes('观察10'), obsText.slice(0, 80));

/* 观察日志：单写者 + 不可变 + 上限 */
const log0 = [];
const log1 = live.appendObservation(log0, { frameId: 3, ts: 10, text: '打开了浏览器' }, 4);
check('appendObservation 不修改入参', log0.length === 0 && log1.length === 1);
check('appendObservation 返回冻结数组', Object.isFrozen(log1) === true);
check('非法观察被忽略', live.appendObservation(log1, { frameId: 0, text: '' }, 4).length === 1);
let rolling = [];
for (let index = 1; index <= 10; index += 1) {
  rolling = live.appendObservation(rolling, { frameId: index, text: `观察${index}` }, 4);
}
check('观察日志按 limit 截断', rolling.length === 4 && rolling[rolling.length - 1].frameId === 10,
  `${rolling.length}/${rolling[rolling.length - 1]?.frameId}`);
check('观察快照取最近 K 条', live.observationSnapshot(rolling, 2).map((entry) => entry.frameId).join(',') === '9,10');
check('观察记录 kind 归一', live.appendObservation([], { frameId: 1, text: 'x', kind: 'weird' }, 4)[0].kind === 'caption');

/* 模型能力 */
check('hasImageModality 识别 image', live.hasImageModality({ inputModalities: ['text', 'image'] }) === true);
check('hasImageModality 拒绝纯文本', live.hasImageModality({ inputModalities: ['text'] }) === false);
check('hasImageModality 缺省视为不支持', live.hasImageModality({}) === false);
check('reasoningEffort 支持 off 时选 off',
  live.pickReasoningEffort({ reasoning: { efforts: [{ id: 'low' }, { id: 'off' }] } }) === 'off');
check('reasoningEffort 不支持 off 时不传',
  live.pickReasoningEffort({ reasoning: { efforts: [{ id: 'low' }] } }) === undefined);
check('reasoningEffort 无元数据不传', live.pickReasoningEffort({}) === undefined);
const catalog = [
  { id: 'text-only', models: [{ id: 'm1', inputModalities: ['text'] }] },
  { id: 'multi', models: [{ id: 'm2' }, { id: 'm3', inputModalities: ['text', 'image'] }] },
];
check('目录回退挑第一个 image 模型',
  JSON.stringify(live.selectImageModelFromCatalog(catalog)) === JSON.stringify({ provider: 'multi', model: 'm3' }),
  JSON.stringify(live.selectImageModelFromCatalog(catalog)));
check('目录里没有 image 模型返回 null',
  live.selectImageModelFromCatalog([{ id: 'a', models: [{ id: 'x', inputModalities: ['text'] }] }]) === null);

/* 帧文件 */
check('frameSeqOf 解析序号', live.frameSeqOf('frame-0007.jpeg') === 7);
check('frameSeqOf 拒绝非帧文件', live.frameSeqOf('digest-0007.json') === -1);
const newFrames = live.listNewFrames(['frame-0002.jpeg', 'frame-0000.jpeg', 'notes.txt', 'frame-0001.jpeg'], 0);
check('增量帧只取大于 cursor 且升序',
  newFrames.map((frame) => frame.seq).join(',') === '1,2', newFrames.map((frame) => frame.seq).join(','));
check('无新帧返回空', live.listNewFrames(['frame-0000.jpeg'], 5).length === 0);
check('consumedFramePaths 拼接目录', live.consumedFramePaths('/tmp/x', [{ seq: 1, name: 'frame-0001.jpeg' }])[0] === join('/tmp/x', 'frame-0001.jpeg'));
check('mediaTypeOfPath 识别 png/jpeg',
  live.mediaTypeOfPath('/a/b.PNG') === 'image/png' && live.mediaTypeOfPath('/a/b.jpeg') === 'image/jpeg');
check('percentile 中位数', live.percentile([10, 20, 30], 0.5) === 20);
check('percentile 空数组为 0', live.percentile([], 0.5) === 0);

const blankState = live.createLiveState();
check('createLiveState 字段齐全',
  ['active', 'phase', 'fps', 'laneCount', 'model', 'committedFrameId', 'visionText', 'answerText', 'error', 'metrics', 'budget']
    .every((key) => key in blankState));
check('状态默认 idle/laneCount 8/metrics 齐全',
  blankState.phase === 'idle' && blankState.laneCount === 8
  && ['inflight', 'queued', 'dropped', 'accepted', 'requests', 'errors', 'firstTokenMsP50', 'firstTokenMsP95']
    .every((key) => typeof blankState.metrics[key] === 'number'),
  JSON.stringify(blankState.metrics));

/* ————————————————————— ①b US1/US2：lane / 聚合 / 变化门控 ————————————————————— */

for (const name of ['runCaptionLane', 'createLanePool', 'createLatestWinsAggregator', 'shouldCommitCaption',
  'digestSidecarPath', 'byteSampleDigest', 'resolveFrameDigest', 'frameChangeDecision']) {
  check(`US1/US2 纯函数导出存在：${name}`, typeof live[name] === 'function', typeof live[name]);
}
check('常量 LANE_MAX_QUEUE = 2', live.LANE_MAX_QUEUE === 2, live.LANE_MAX_QUEUE);
check('常量 LANE_DEADLINE_MS = 4000', live.LANE_DEADLINE_MS === 4000, live.LANE_DEADLINE_MS);
check('常量 DIGEST_SIDECAR_SUFFIX = .digest', live.DIGEST_SIDECAR_SUFFIX === '.digest', live.DIGEST_SIDECAR_SUFFIX);

/* 变化门控：首个帧派发、同摘要不派发、摘要变化派发 */
const dec1 = live.frameChangeDecision('', 'D1');
check('首个帧必须派发', dec1.changed === true && dec1.reason === 'first_frame', JSON.stringify(dec1));
const dec2 = live.frameChangeDecision('D1', 'D1');
check('相同摘要（静止/噪声）不派发', dec2.changed === false && dec2.reason === 'unchanged', JSON.stringify(dec2));
const dec3 = live.frameChangeDecision('D1', 'D2');
check('摘要变化才派发', dec3.changed === true && dec3.reason === 'changed', JSON.stringify(dec3));

/* 字节摘要回退 */
const bufA = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256));
const bufB = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7 + 1) % 256));
check('字节摘要：相同缓冲相同摘要', live.byteSampleDigest(bufA) === live.byteSampleDigest(bufA));
check('字节摘要：不同缓冲不同摘要', live.byteSampleDigest(bufA) !== live.byteSampleDigest(bufB));
check('字节摘要：空缓冲返回 0:', live.byteSampleDigest(Buffer.alloc(0)) === '0:');
const pref = live.resolveFrameDigest({ sidecarDigest: 'SIDECAR', buffer: bufA });
check('resolveFrameDigest 优先 sidecar', pref.digest === 'SIDECAR' && pref.source === 'sidecar', JSON.stringify(pref));
const fallback = live.resolveFrameDigest({ sidecarDigest: '', buffer: bufA });
check('resolveFrameDigest 缺失回退字节摘要', fallback.source === 'bytes' && fallback.digest === live.byteSampleDigest(bufA),
  JSON.stringify(fallback));
check('digestSidecarPath 映射 frame-0000.digest',
  live.digestSidecarPath('/tmp/rec/frame-0000.jpeg') === '/tmp/rec/frame-0000.digest',
  live.digestSidecarPath('/tmp/rec/frame-0000.jpeg'));

/* 变化门控端到端（纯函数组合）：不变帧 0 派发、预算不因跳过增长 */
{
  const gateLedger = live.createBudgetLedger({ now: 0 });
  let lastDigest = '';
  let dispatched = 0;
  const gatePool = live.createLanePool({
    concurrency: 8, maxQueue: 2, deadlineMs: 4000,
    runner: async () => ({ ok: true, text: 'x', firstTokenMs: 1 }),
    onCandidate: () => true,
  });
  function gateStep(buffer, sidecarDigest) {
    const resolved = live.resolveFrameDigest({ sidecarDigest, buffer });
    const decision = live.frameChangeDecision(lastDigest, resolved.digest);
    if (!decision.changed) return 'skipped';
    lastDigest = resolved.digest;
    const estimate = live.estimateRequestTokens({ text: '', imageBytes: buffer.length, maxTokens: 120 });
    const charge = live.budgetPrecharge(gateLedger, estimate.totalTokens, 0);
    if (!charge.allowed) return 'paused';
    dispatched += 1;
    gatePool.dispatch({ id: dispatched, bytes: buffer.length, data: 'AAAA' });
    return 'dispatched';
  }
  const step1 = gateStep(bufA, '');
  const usedAfterFirst = gateLedger.usedMinute;
  const step2 = gateStep(bufA, ''); // 同一字节 → 同摘要
  const usedAfterSkip = gateLedger.usedMinute;
  check('变化门控：跳过帧不消耗预算（第 2 帧）', usedAfterSkip === usedAfterFirst,
    `${usedAfterFirst} -> ${usedAfterSkip}`);
  const step3 = gateStep(bufB, 'DIGEST-1');
  const usedBeforeNoiseSkip = gateLedger.usedMinute;
  const step4 = gateStep(bufB, 'DIGEST-1'); // sidecar 相同（模拟只有噪声变化）→ 跳过
  const usedAfterNoiseSkip = gateLedger.usedMinute;
  const step5 = gateStep(bufB, 'DIGEST-2'); // digest 变化 → 派发
  gatePool.stop();
  check('变化门控：首帧派发', step1 === 'dispatched', step1);
  check('变化门控：字节摘要相同的静止帧 0 派发', step2 === 'skipped', step2);
  check('变化门控：sidecar 相同（噪声）0 派发', step4 === 'skipped', step4);
  check('变化门控：digest 变化后派发', step3 === 'dispatched' && step5 === 'dispatched', `${step3}/${step5}`);
  check('变化门控：噪声跳过帧不消耗预算', usedAfterNoiseSkip === usedBeforeNoiseSkip,
    `${usedBeforeNoiseSkip} -> ${usedAfterNoiseSkip}`);
  check('变化门控：派发计数只计真实变化帧', dispatched === 3, dispatched);
}

/* lane 单帧 runner：text-delta 聚合、reasoning 丢弃、首 token 回调、image 块 */
{
  const laneCalls = [];
  const fakeLaneLlm = {
    stream(request) {
      laneCalls.push(request);
      return (async function* genLane() {
        yield { type: 'block-start', index: 0, blockType: 'text' };
        yield { type: 'reasoning-delta', index: 0, text: '内部思考' };
        yield { type: 'text-delta', index: 0, text: '设置' };
        yield { type: 'text-delta', index: 0, text: '页面。' };
        yield { type: 'finish', reason: { kind: 'completed' }, usage: { totalTokens: 55 } };
      })();
    },
  };
  let firstTokenCalls = 0;
  const laneResult = await live.runCaptionLane({
    llm: fakeLaneLlm,
    model: { provider: 'p2', model: 'vision', reasoningEffort: 'off' },
    frame: { data: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64'), bytes: 4, mediaType: 'image/jpeg' },
    observations: [],
    onFirstToken: () => { firstTokenCalls += 1; },
    diag: () => {},
  });
  check('lane 聚合 text-delta 文本', laneResult.text === '设置页面。', laneResult.text);
  check('lane 丢弃 reasoning-delta（不进正文）', laneResult.text.indexOf('思考') < 0);
  check('lane 首 token 回调只触发一次', firstTokenCalls === 1, firstTokenCalls);
  check('lane 记录首 token 与 finish/usage',
    typeof laneResult.firstTokenMs === 'number' && laneResult.finishKind === 'completed'
    && laneResult.usageTotalTokens === 55 && laneResult.ok === true,
    JSON.stringify({ first: laneResult.firstTokenMs, kind: laneResult.finishKind, usage: laneResult.usageTotalTokens }));
  check('lane 请求含 image 块 + temperature 0 + reasoningEffort off',
    laneCalls[0].messages[0].content.some((block) => block.type === 'image' && block.data.length > 0)
    && laneCalls[0].temperature === 0 && laneCalls[0].reasoningEffort === 'off',
    JSON.stringify({ temp: laneCalls[0]?.temperature, effort: laneCalls[0]?.reasoningEffort }));

  /* 真实核心 llm.stream 的 usage 是独立 chunk（不是挂在 finish 上）。 */
  const usageLane = await live.runCaptionLane({
    llm: {
      stream() {
        return (async function* genUsage() {
          yield { type: 'text-delta', index: 0, text: '看到窗口。' };
          yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
    model: { provider: 'p2', model: 'vision', reasoningEffort: 'off' },
    frame: { data: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64'), bytes: 4, mediaType: 'image/jpeg' },
    observations: [],
    diag: () => {},
  });
  check('lane 识别独立 usage 块（真实核心协议）',
    usageLane.ok === true && usageLane.finishKind === 'stop' && usageLane.usageTotalTokens === 15,
    JSON.stringify({ ok: usageLane.ok, kind: usageLane.finishKind, usage: usageLane.usageTotalTokens }));
}

/* lane pool：8 路并发基本调度 + stop 后不再派发 */
{
  const candidates = [];
  const pool = live.createLanePool({
    concurrency: 8, maxQueue: 2, deadlineMs: 4000,
    runner: async (frame, laneCtx) => {
      laneCtx.onFirstToken(1);
      return { ok: true, text: `frame-${frame.id}`, firstTokenMs: 1 };
    },
    onCandidate: (candidate) => { candidates.push(candidate); return true; },
  });
  pool.dispatch({ id: 1, data: 'AAAA' });
  pool.dispatch({ id: 2, data: 'BBBB' });
  const deadlinePool = Date.now() + 1000;
  while (Date.now() < deadlinePool && candidates.length < 2) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 5));
  }
  check('lane pool 空闲即派发并产出候选', candidates.length === 2, candidates.length);
  check('lane pool 计数 requests >= 2', pool.metrics().requests >= 2, pool.metrics().requests);
  pool.stop();
  const afterStop = pool.dispatch({ id: 3, data: 'CCCC' });
  check('lane pool stop 后拒绝新帧', afterStop.scheduled === false, JSON.stringify(afterStop));
  check('lane pool concurrency 固定 8', pool.snapshot().lanes.length === 8, pool.snapshot().lanes.length);
}

/* latest-wins 聚合器：旧帧不得覆盖新帧 */
{
  let committedEvents = 0;
  const agg = live.createLatestWinsAggregator({ onCommit: () => { committedEvents += 1; } });
  const c5 = agg.commit({ frameId: 5, text: '新画面' });
  const c3 = agg.commit({ frameId: 3, text: '旧画面' });
  const afterOld = agg.snapshot();
  const c6 = agg.commit({ frameId: 6, text: '更新画面' });
  check('latest-wins 提交新帧', c5 !== null && c5.seq === 1, JSON.stringify(c5));
  check('latest-wins 拒绝旧帧覆盖', c3 === null && afterOld.committedFrameId === 5, JSON.stringify(afterOld));
  check('latest-wins 更新帧继续提交并自增 seq', c6 !== null && c6.seq === 2, JSON.stringify(c6));
  check('latest-wins 空文本不提交', agg.commit({ frameId: 9, text: '   ' }) === null);
  check('latest-wins 提交回调次数正确', committedEvents === 2, committedEvents);
  check('shouldCommitCaption 严格大于', live.shouldCommitCaption(5, 5) === false && live.shouldCommitCaption(5, 6) === true);
}


/* ————————————————————— ①c US3/US4：派发门 / 敏感护栏 / 状态字段 ————————————————————— */

for (const name of ['frameDispatchGate', 'liveSensitiveCategoryOf', 'sensitiveCategorySource', 'cuaAppRefBundle']) {
  check(`US4 纯函数导出存在：${name}`, typeof live[name] === 'function', typeof live[name]);
}
check('常量 ANSWER_MAX_TOKENS = 400', live.ANSWER_MAX_TOKENS === 400, live.ANSWER_MAX_TOKENS);
check('常量 ANSWER_DEADLINE_MS = 8000', live.ANSWER_DEADLINE_MS === 8000, live.ANSWER_DEADLINE_MS);
check('常量 DEGRADED_MIN_INTERVAL_MS = 1000', live.DEGRADED_MIN_INTERVAL_MS === 1000, live.DEGRADED_MIN_INTERVAL_MS);
check('错误码包含 sensitive_paused（敏感暂停可展示）', live.LIVE_ERROR_CODES.includes('sensitive_paused'),
  JSON.stringify(live.LIVE_ERROR_CODES));
check('预算默认比例 80% 降级 / 100% 暂停',
  live.BUDGET_DEFAULTS.degradeRatio === 0.8 && live.BUDGET_DEFAULTS.pauseRatio === 1,
  JSON.stringify(live.BUDGET_DEFAULTS));

const freshState = live.createLiveState();
check('状态新增 paused/pauseReason/notice/answerDone 字段',
  ['paused', 'pauseReason', 'notice', 'answerDone'].every((key) => key in freshState),
  JSON.stringify({ paused: freshState.paused, notice: freshState.notice, answerDone: freshState.answerDone }));
check('状态默认未暂停且无提示', freshState.paused === false && freshState.notice === '');
check('metrics 新增 suppressed/answers/answerPreempts/budgetPauses/sensitivePauses',
  ['suppressed', 'answers', 'answerPreempts', 'budgetPauses', 'sensitivePauses']
    .every((key) => typeof freshState.metrics[key] === 'number'),
  JSON.stringify(freshState.metrics));
check('diag 计数器存在且全为数字',
  typeof freshState.diag === 'object'
  && ['asks', 'answerCommits', 'budgetPauses', 'sensitivePauses', 'resumes', 'framesSuppressed']
    .every((key) => typeof freshState.diag[key] === 'number'),
  JSON.stringify(freshState.diag));

/* 派发门：暂停 / 预算耗尽 / 80% 降级限速 / 正常 */
{
  const normal = live.frameDispatchGate({ paused: false, budget: null, fps: 2, lastDispatchAt: 0, now: 1000 });
  check('派发门：正常时允许且无限速', normal.allowed === true && normal.minIntervalMs === 0, JSON.stringify(normal));
  const paused = live.frameDispatchGate({ paused: true, budget: null, fps: 2, lastDispatchAt: 0, now: 1000 });
  check('派发门：暂停时拒绝（reason=paused）', paused.allowed === false && paused.reason === 'paused', JSON.stringify(paused));
  const pausedLedger = live.createBudgetLedger({ now: 0 });
  live.budgetPrecharge(pausedLedger, 130000, 0); // > minute 上限 → paused
  const budgetPaused = live.frameDispatchGate({ paused: false, budget: pausedLedger, fps: 2, lastDispatchAt: 0, now: 1000 });
  check('派发门：预算 100% 拒绝（reason=budget_paused）',
    budgetPaused.allowed === false && budgetPaused.reason === 'budget_paused', JSON.stringify(budgetPaused));
  const degLedger = live.createBudgetLedger({ now: 0 });
  live.budgetPrecharge(degLedger, 100000, 0); // 83% → degraded
  const throttled = live.frameDispatchGate({ paused: false, budget: degLedger, fps: 2, lastDispatchAt: 500, now: 1000 });
  check('派发门：降级后 1s 内拒绝（reason=degraded_throttle）',
    throttled.allowed === false && throttled.reason === 'degraded_throttle' && throttled.fps === 1,
    JSON.stringify(throttled));
  const throttledOk = live.frameDispatchGate({ paused: false, budget: degLedger, fps: 2, lastDispatchAt: 1000, now: 2100 });
  check('派发门：降级后满 1s 允许', throttledOk.allowed === true && throttledOk.fps === 1, JSON.stringify(throttledOk));
}

/* 敏感护栏：复用电脑控制模块导出的 sensitiveCategoryOf */
check('敏感类别来源为 dshm-computer-control 导出', live.sensitiveCategorySource() === 'computer-control',
  live.sensitiveCategorySource());
check('命中 banking 类别', live.liveSensitiveCategoryOf('com.icbc.harmony', live.defaultSensitiveSettings()) === 'banking',
  live.liveSensitiveCategoryOf('com.icbc.harmony', live.defaultSensitiveSettings()));
check('命中 payment 类别', live.liveSensitiveCategoryOf('com.alipay.harmony', live.defaultSensitiveSettings()) === 'payment',
  live.liveSensitiveCategoryOf('com.alipay.harmony', live.defaultSensitiveSettings()));
check('普通应用不命中', live.liveSensitiveCategoryOf('com.huawei.hmos.notepad', live.defaultSensitiveSettings()) === '');
check('空 bundle 不命中', live.liveSensitiveCategoryOf('', live.defaultSensitiveSettings()) === '');
check('cuaAppRefBundle 取 app_ref.bundle_id',
  live.cuaAppRefBundle({ app_ref: { bundle_id: 'com.icbc.x' } }) === 'com.icbc.x',
  live.cuaAppRefBundle({ app_ref: { bundle_id: 'com.icbc.x' } }));
check('cuaAppRefBundle 取 appRef.bundleId',
  live.cuaAppRefBundle({ appRef: { bundleId: 'com.alipay.y' } }) === 'com.alipay.y');
check('cuaAppRefBundle 支持字符串 app', live.cuaAppRefBundle({ app: 'com.ccb.z' }) === 'com.ccb.z');
check('cuaAppRefBundle 无 app_ref 返回空', live.cuaAppRefBundle({ x: 1 }) === '');

/* 审计静态：模块不得持久化帧字节/用户正文（只允许读取与删除临时帧） */
const liveSource = read('hostcore/app/dshm-live-vision.cjs');
const computerControlSource = read('hostcore/app/dshm-computer-control.cjs');
const mainForHook = read('hostcore/app/main.js');
check('电脑控制工具调用回调已接线（敏感 app_ref 自动暂停）',
  computerControlSource.includes('opts.onToolCall(toolName, args)')
  && mainForHook.includes('onToolCall: liveVisionBridge')
  && mainForHook.includes('liveVisionBridge.noteCuaToolCall(toolName, args)'));
check('模块不含 writeFileSync/appendFileSync（不落盘帧/明文）',
  !liveSource.includes('writeFileSync') && !liveSource.includes('appendFileSync'));
check('模块不保存用户提问正文（无 state.userText 字段）', !liveSource.includes('state.userText'));
check('观察日志只在 answer 完成时写入摘要（appendObservation 带 kind answer）',
  liveSource.includes("kind: 'answer'") && liveSource.includes('truncate(result.text, 120)'));


/* ————————————————————— ② 接线：main.js ————————————————————— */

const mainText = read('hostcore/app/main.js');
check('main.js require 实时视觉模块', mainText.includes("require('./dshm-live-vision.cjs')") || mainText.includes('require("./dshm-live-vision.cjs")'));
check('main.js 调用 registerLiveVision 并传 home/workspace/diag',
  /registerLiveVision\(ctx,\s*\{[\s\S]{0,200}?home:\s*HOME_DIR[\s\S]{0,120}?workspace:\s*WORKSPACE_DIR[\s\S]{0,60}?diag/.test(mainText));
const companionAt = mainText.indexOf('companion.registerCompanion(ctx');
const liveAt = mainText.indexOf('registerLiveVision(ctx');
check('实时视觉注册在 companion 之后', companionAt > 0 && liveAt > companionAt, `${companionAt} -> ${liveAt}`);
const liveBlock = mainText.slice(Math.max(0, liveAt - 500), liveAt + 400);
check('实时视觉注册包在 try/catch 里（异常只 diag）',
  liveBlock.includes('try {') && liveBlock.includes('catch (e)'));

/* ————————————————————— ③ 端点与 probe（假 ctx / 假 llm） ————————————————————— */

const workRoot = mkdtempSync(join(tmpdir(), 'dshm-live-vision-'));
const home = join(workRoot, 'home');
mkdirSync(home, { recursive: true });

/* 造一个“端口不可达”的 host-ready：start 应把录制失败映射成 record_failed，而不是抛穿。 */
writeFileSync(join(home, 'host-ready.json'), JSON.stringify({
  baseUrl: 'http://127.0.0.1:33123', port: 33123, token: 'live-token',
}), 'utf8');

/* 假 JPEG（探针只需要非空字节 + 扩展名）。 */
const frameDir = join(workRoot, 'frames');
mkdirSync(frameDir, { recursive: true });
const framePath = join(frameDir, 'frame-0000.jpeg');
writeFileSync(framePath, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048, 7)]));

const streamCalls = [];
function makeFakeLlm({ imageSupported = true, efforts = [{ id: 'off', name: 'off' }] } = {}) {
  return {
    listProviders() { return [{ id: 'p1' }, { id: 'p2' }]; },
    async listModels(provider) {
      return provider === 'p1'
        ? [{ id: 'text-only', inputModalities: ['text'] }]
        : [{ id: 'vision', inputModalities: ['text', 'image'] }];
    },
    async resolveModelInfo(provider, model) {
      if (!imageSupported) return { provider, id: model, name: model, inputModalities: ['text'] };
      return { provider, id: model, name: model, inputModalities: ['text', 'image'], reasoning: { efforts } };
    },
    stream(request) {
      streamCalls.push(request);
      return (async function* generate() {
        yield { type: 'block-start', index: 0, blockType: 'text' };
        yield { type: 'reasoning-delta', index: 0, text: '思考' };
        yield { type: 'text-delta', index: 0, text: '当前是' };
        yield { type: 'text-delta', index: 0, text: '设置页面。' };
        yield { type: 'block-end', index: 0 };
        yield { type: 'finish', reason: { kind: 'completed' }, usage: { totalTokens: 4321 } };
      })();
    },
  };
}

function makeCtx(llm) {
  const routes = new Map();
  return {
    routes,
    ctx: {
      webServer: { register(spec) { routes.set(spec.path, spec); } },
      get(name) {
        if (name === 'llm') return llm;
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'p2', model: 'vision' }) };
        return false;
      },
    },
  };
}

const oldEnv = {
  form: process.env.DSHM_DEVICE_FORM,
  module: process.env.DSHM_ENTRY_MODULE,
  pc: process.env.DSHM_PC_MODE,
  probe: process.env.DSHM_LIVE_NO_PROBE,
};
const ctxA = makeCtx(makeFakeLlm());
const auth = { 'x-dshm-token': 'live-token' };
const post = (body) => fakeReq({
  method: 'POST',
  headers: { ...auth, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

try {
  process.env.DSHM_DEVICE_FORM = 'desktop';
  process.env.DSHM_ENTRY_MODULE = 'entry';
  delete process.env.DSHM_PC_MODE;

  const bridgeB = live.registerLiveVision(ctxA.ctx, { home, workspace: workRoot, diag: () => {} });
  check('桌面 entry 形态注册返回 supported=true', bridgeB?.supported === true, String(bridgeB?.supported));
  check('注册期零副作用：未启动采样/未发请求',
    bridgeB?.status().active === false && streamCalls.length === 0,
    JSON.stringify({ active: bridgeB?.status().active, calls: streamCalls.length }));
  const statusRoute = ctxA.routes.get('/dshm-live/status');
  const controlRoute = ctxA.routes.get('/dshm-live/control');
  check('注册了 /dshm-live/status 与 /dshm-live/control', !!statusRoute && !!controlRoute);

  check('status 无 token 必须 401', (await invoke(statusRoute, fakeReq({}))).status === 401);
  check('status 非回环 host 必须 403',
    (await invoke(statusRoute, fakeReq({ headers: { ...auth, host: '10.1.1.1:3120' } }))).status === 403);
  const initial = await invoke(statusRoute, fakeReq({ headers: auth }));
  check('status 200 且 supported=true', initial.status === 200 && initial.json.supported === true,
    `${initial.status}/${initial.json?.supported}`);
  check('status 初始 active=false/phase=idle/laneCount=8',
    initial.json.active === false && initial.json.phase === 'idle' && initial.json.laneCount === 8,
    JSON.stringify({ active: initial.json.active, phase: initial.json.phase, laneCount: initial.json.laneCount }));
  check('status 暴露 budget/metrics/model 字段',
    initial.json.budget && typeof initial.json.budget.minuteLimit === 'number'
    && initial.json.metrics && typeof initial.json.metrics.dropped === 'number'
    && 'model' in initial.json);

  check('control 无 token 401',
    (await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'status' }),
    }))).status === 401);
  check('control 非 POST 405',
    (await invoke(controlRoute, fakeReq({ method: 'GET', headers: auth }))).status === 405);
  check('control 非 JSON content-type 415',
    (await invoke(controlRoute, fakeReq({ method: 'POST', headers: { ...auth, 'content-type': 'text/plain' }, body: 'x' }))).status === 415);
  check('control 缺 action 400',
    (await invoke(controlRoute, post({}))).status === 400);
  check('control 未知 action 400',
    (await invoke(controlRoute, post({ action: 'nope' }))).status === 400);
  check('超大 body 被拒（64KB 限制）',
    (await invoke(controlRoute, post({ action: 'status', pad: 'x'.repeat(70000) }))).status === 400);

  const speech = await invoke(controlRoute, post({ action: 'setSpeech', enabled: true }));
  check('setSpeech 生效', speech.status === 200 && speech.json.speechEnabled === true, JSON.stringify(speech.json?.speechEnabled));
  const badSpeech = await invoke(controlRoute, post({ action: 'setSpeech', enabled: 'yes' }));
  check('setSpeech 非布尔 400', badSpeech.status === 400 && badSpeech.json.code === 'invalid_request');

  const budgetSet = await invoke(controlRoute, post({ action: 'setBudget', minuteLimit: 5000, sessionLimit: 9000 }));
  check('setBudget 生效',
    budgetSet.status === 200 && budgetSet.json.budget.minuteLimit === 5000 && budgetSet.json.budget.sessionLimit === 9000,
    JSON.stringify(budgetSet.json?.budget));
  const badBudget = await invoke(controlRoute, post({ action: 'setBudget', minuteLimit: -1 }));
  check('setBudget 非法值 400', badBudget.status === 400);
  const budgetOff = await invoke(controlRoute, post({ action: 'setBudget', minuteLimitEnabled: false }));
  check('setBudget 可关闭每分钟限额',
    budgetOff.status === 200 && budgetOff.json.budget.minuteLimitEnabled === false,
    JSON.stringify(budgetOff.json?.budget));
  const badBudgetFlag = await invoke(controlRoute, post({ action: 'setBudget', minuteLimitEnabled: 'no' }));
  check('setBudget 非布尔开关 400', badBudgetFlag.status === 400 && badBudgetFlag.json.code === 'invalid_request');
  const budgetOn = await invoke(controlRoute, post({ action: 'setBudget', minuteLimitEnabled: true }));
  check('setBudget 可重新开启每分钟限额',
    budgetOn.status === 200 && budgetOn.json.budget.minuteLimitEnabled === true,
    JSON.stringify(budgetOn.json?.budget));

  const ask = await invoke(controlRoute, post({ action: 'ask', text: '屏幕是什么' }));
  check('ask 本轮明确返回 not_ready（未伪造成功）',
    ask.json.ok === false && ask.json.code === 'not_ready', JSON.stringify(ask.json?.code));

  /* probe：假 llm + 真实帧文件，验证 chunk 统计/首 token/usage/预算校正 */
  const probe = await invoke(controlRoute, post({ action: 'probe', framePath, text: '描述屏幕' }));
  check('probe 返回 ok=true', probe.status === 200 && probe.json.probe?.ok === true,
    `${probe.status}/${probe.json?.code || ''}`);
  const probeData = probe.json.probe || {};
  check('probe 记录 chunk 类型', probeData.chunkTypes?.['text-delta'] === 2 && probeData.chunkTypes?.finish === 1,
    JSON.stringify(probeData.chunkTypes));
  check('probe 首 token 延迟已统计（>=0 且 requests 增加）',
    typeof probeData.firstTokenMs === 'number' && probe.json.metrics.requests >= 1,
    probeData.firstTokenMs);
  check('probe 聚合文本正确', probeData.text === '当前是设置页面。', probeData.text);
  check('probe 记录 finish reason 与 usage',
    probeData.finishKind === 'completed' && probeData.usageTotalTokens === 4321,
    `${probeData.finishKind}/${probeData.usageTotalTokens}`);
  check('probe 请求带 image 块 + reasoningEffort:off',
    streamCalls.length >= 1
    && streamCalls[0].messages[0].content.some((block) => block.type === 'image')
    && streamCalls[0].reasoningEffort === 'off'
    && streamCalls[0].temperature === 0,
    JSON.stringify({ effort: streamCalls[0]?.reasoningEffort, temp: streamCalls[0]?.temperature }));
  check('probe 用 usage 校正预算（usedMinute=4321）',
    probe.json.budget.usedMinute === 4321, probe.json.budget.usedMinute);

  /* start：模型可解析，但录制端口不可达 ⇒ record_failed / not_ready，且不抛穿、状态可展示 */
  const startRes = await invoke(controlRoute, post({ action: 'start', fps: 2 }));
  check('start 录制失败映射为可展示错误码',
    startRes.json.ok === false && ['record_failed', 'not_ready'].includes(startRes.json.code),
    JSON.stringify({ status: startRes.status, code: startRes.json.code }));
  check('start 失败后 phase=error 且 error 非空',
    startRes.json.phase === 'error' && typeof startRes.json.error === 'string' && startRes.json.error.length > 0,
    JSON.stringify({ phase: startRes.json.phase, error: startRes.json.error }));
  check('start 失败后 active=false（不假装在跑）', startRes.json.active === false);

  const stopped = await invoke(controlRoute, post({ action: 'stop' }));
  check('stop 回到 idle 并清空输出',
    stopped.json.phase === 'idle' && stopped.json.active === false
    && stopped.json.visionText === '' && stopped.json.model === null,
    JSON.stringify({ phase: stopped.json.phase, model: stopped.json.model }));

  /* 预算耗尽：start 必须 budget_paused，且不启动录制 */
  await invoke(controlRoute, post({ action: 'setBudget', minuteLimit: 1 }));
  const pausedView = await invoke(statusRoute, fakeReq({ headers: auth }));
  check('setBudget 压到已用量以下 ⇒ status 显示 paused', pausedView.json.budget.paused === true,
    JSON.stringify(pausedView.json.budget));
  const pausedStart = await invoke(controlRoute, post({ action: 'start' }));
  check('预算耗尽时 start ⇒ budget_paused（不偷跑）',
    pausedStart.json.ok === false && pausedStart.json.code === 'budget_paused',
    JSON.stringify({ ok: pausedStart.json.ok, code: pausedStart.json.code }));
  check('预算耗尽 start 后 active=false', pausedStart.json.active === false);
  await invoke(controlRoute, post({ action: 'stop' }));

  /* 模型不支持图片：start 必须 image_unsupported，不静默降级 */
  const ctxNoImage = makeCtx(makeFakeLlm({ imageSupported: false }));
  live.registerLiveVision(ctxNoImage.ctx, { home, workspace: workRoot, diag: () => {} });
  const noImageRes = await invoke(ctxNoImage.routes.get('/dshm-live/control'), post({ action: 'start' }));
  check('当前模型不支持图片 ⇒ image_unsupported（不自动换模型）',
    noImageRes.json.ok === false && noImageRes.json.code === 'image_unsupported',
    JSON.stringify(noImageRes.json?.code));

  /* llm 缺失：start 必须 not_ready */
  const ctxNoLlm = { routes: new Map(), ctx: { webServer: { register(spec) { ctxNoLlm.routes.set(spec.path, spec); } }, get() { return false; } } };
  live.registerLiveVision(ctxNoLlm.ctx, { home, workspace: workRoot, diag: () => {} });
  const noLlmRes = await invoke(ctxNoLlm.routes.get('/dshm-live/control'), post({ action: 'start' }));
  check('llm 缺失 ⇒ not_ready', noLlmRes.json.ok === false && noLlmRes.json.code === 'not_ready',
    JSON.stringify(noLlmRes.json?.code));

  /* 不支持形态：路由照常注册但一律 supported:false，且不触达 llm/录制 */
  const ctxPhone = makeCtx(makeFakeLlm());
  const before = streamCalls.length;
  process.env.DSHM_DEVICE_FORM = 'phone';
  delete process.env.DSHM_PC_MODE;
  const bridgePhone = live.registerLiveVision(ctxPhone.ctx, { home, workspace: workRoot, diag: () => {} });
  check('phone 形态注册返回 supported=false', bridgePhone?.supported === false);
  const phoneStatus = await invoke(ctxPhone.routes.get('/dshm-live/status'), fakeReq({ headers: auth }));
  check('phone status 200 + ok:true + supported:false',
    phoneStatus.status === 200 && phoneStatus.json.ok === true && phoneStatus.json.supported === false,
    JSON.stringify({ status: phoneStatus.status, ok: phoneStatus.json.ok, supported: phoneStatus.json.supported }));
  const phoneStart = await invoke(ctxPhone.routes.get('/dshm-live/control'), post({ action: 'start' }));
  check('phone start 返回 ok:true/supported:false（不报 500）',
    phoneStart.status === 200 && phoneStart.json.ok === true && phoneStart.json.supported === false,
    JSON.stringify({ status: phoneStart.status, ok: phoneStart.json.ok }));
  check('phone 形态不发起任何模型请求', streamCalls.length === before, `${before} -> ${streamCalls.length}`);
} finally {
  /* 还原环境变量，避免污染同进程后续断言 */
  for (const [key, value] of [
    ['DSHM_DEVICE_FORM', oldEnv.form],
    ['DSHM_ENTRY_MODULE', oldEnv.module],
    ['DSHM_PC_MODE', oldEnv.pc],
  ]) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  /* workRoot 在 ③b/③c 仍要用，统一在脚本末尾清理。 */
}

/* ————————————————————— ③b 帧泵：增量消费 + 删帧 + 280 帧无缝续接 ————————————————————— */

{
  const pumpDir = join(workRoot, 'pump-a');
  const pumpDir2 = join(workRoot, 'pump-b');
  mkdirSync(pumpDir, { recursive: true });
  mkdirSync(pumpDir2, { recursive: true });
  const total = 285;
  for (let index = 0; index < total; index += 1) {
    writeFileSync(join(pumpDir, `frame-${String(index).padStart(4, '0')}.jpeg`), Buffer.from([0xff, 0xd8, index % 256]));
  }
  const seen = [];
  const clientCalls = { stop: 0, start: 0, startArgs: [] };
  const fakeClient = {
    async stop() { clientCalls.stop += 1; return {}; },
    async start(args) { clientCalls.start += 1; clientCalls.startArgs.push(args || {}); return { dir: pumpDir2, frames: 0 }; },
  };
  const pump = live.createFramePump({
    client: fakeClient,
    pollMs: 20,
    fps: 2,
    digest: true,
    onFrames: (frames) => { for (const frame of frames) seen.push(frame.seq); },
  });
  await pump.start({ dir: pumpDir, frames: 0 });
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline && clientCalls.start === 0) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  await pump.stopSession();
  check('帧泵按序号升序增量消费', seen.length === total && seen[0] === 0 && seen[seen.length - 1] === total - 1,
    `${seen.length}/${seen[0]}/${seen[seen.length - 1]}`);
  check('消费后删除已用帧文件', existsSync(join(pumpDir, 'frame-0000.jpeg')) === false);
  check('达到 280 帧 stop→start 无缝续接',
    clientCalls.stop === 1 && clientCalls.start === 1, JSON.stringify(clientCalls));
  check('续接新 session 仍带 digest:true（避免静止门控退化）',
    clientCalls.startArgs[0]?.digest === true, JSON.stringify(clientCalls.startArgs));
}

/* ————————————————————— ③c CUA 录制客户端：回环工具端点契约 ————————————————————— */

{
  const { createServer } = await import('node:http');
  const received = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      let parsed = null;
      try { parsed = JSON.parse(body); } catch { parsed = null; }
      received.push({ path: request.url, token: request.headers['x-dshm-token'], body: parsed });
      if (parsed && parsed.tool === 'computer_record_start') {
        const payload = JSON.stringify({ ok: true, data: { sessionId: 'rec-1', dir: join(workRoot, 'rec'), frames: 0, bytes: 0, durationMs: 0 } });
        response.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
        response.end(payload);
        return;
      }
      if (parsed && parsed.tool === 'computer_record_stop') {
        const payload = JSON.stringify({ ok: true, data: { sessionId: 'rec-1', dir: join(workRoot, 'rec'), frames: 12, bytes: 1, durationMs: 1 } });
        response.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
        response.end(payload);
        return;
      }
      const payload = JSON.stringify({ ok: false, code: 'policy_denied', message: 'denied' });
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
      response.end(payload);
    });
  });
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const port = server.address().port;
  const clientHome = join(workRoot, 'record-home');
  mkdirSync(clientHome, { recursive: true });
  writeFileSync(join(clientHome, 'host-ready.json'), JSON.stringify({
    baseUrl: `http://127.0.0.1:${port}`, port, token: 'record-token',
  }), 'utf8');

  const emptyClient = live.createCuaRecordClient({ home: join(workRoot, 'no-such-home') });
  let notReady = null;
  try { await emptyClient.start({ fps: 2 }); } catch (error) { notReady = error; }
  check('host-ready 缺失 ⇒ 录制客户端报 not_ready', notReady?.code === 'not_ready', String(notReady?.code));

  const client = live.createCuaRecordClient({ home: clientHome, timeoutMs: 2000 });
  const started = await client.start({ fps: 3, maxFrames: 300 });
  check('录制开始走 /dshm-computer-control/tool 并返回 dir',
    started.dir === join(workRoot, 'rec')
    && received[0]?.path === '/dshm-computer-control/tool'
    && received[0]?.token === 'record-token',
    JSON.stringify({ path: received[0]?.path, token: received[0]?.token }));
  check('computer_record_start args 含 fps/maxFrames',
    received[0]?.body?.tool === 'computer_record_start'
    && received[0]?.body?.args?.fps === 3 && received[0]?.body?.args?.maxFrames === 300,
    JSON.stringify(received[0]?.body));
  check('默认不开 digest（保持既有录制行为）', received[0]?.body?.args?.digest === undefined,
    String(received[0]?.body?.args?.digest));
  const digestStart = await client.start({ fps: 2, digest: true });
  check('显式 digest:true 才透传', digestStart.dir.length > 0 && received[1]?.body?.args?.digest === true,
    JSON.stringify(received[1]?.body?.args));
  const stopRes = await client.stop();
  check('录制停止走 computer_record_stop 且返回 frames',
    received[2]?.body?.tool === 'computer_record_stop' && stopRes.frames === 12,
    JSON.stringify({ tool: received[2]?.body?.tool, frames: stopRes.frames }));

  let denied = null;
  try { await client.screenshotPath(); } catch (error) { denied = error; }
  check('工具失败映射为可展示错误（record_failed + 原始码）',
    denied?.code === 'record_failed' && denied.message.includes('policy_denied'),
    `${denied?.code}: ${denied?.message}`);
  check('computer_get_state 带 include_screenshot:true',
    received[3]?.body?.tool === 'computer_get_state' && received[3]?.body?.args?.include_screenshot === true,
    JSON.stringify(received[3]?.body));

  await new Promise((resolveClose) => server.close(resolveClose));
}

/* ————————————————————— ③d US3/US4：ask / 抢占 / 预算暂停 / 敏感暂停（完整会话） ————————————————————— */

async function waitFor(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  return predicate();
}

try {
  process.env.DSHM_DEVICE_FORM = 'desktop';
  process.env.DSHM_ENTRY_MODULE = 'entry';
  delete process.env.DSHM_PC_MODE;

  const { createServer } = await import('node:http');
  const liveRecDir = join(workRoot, 'rec-live');
  mkdirSync(liveRecDir, { recursive: true });
  const recStartArgs = [];
  const recServer = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => { raw += chunk; });
    request.on('end', () => {
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch { parsed = null; }
      const tool = parsed && parsed.tool;
      if (tool === 'computer_record_start') recStartArgs.push({ ...(parsed.args || {}) });
      const payload = tool === 'computer_record_start'
        ? JSON.stringify({ ok: true, data: { sessionId: 'live-1', dir: liveRecDir, frames: 0, bytes: 0, durationMs: 0 } })
        : JSON.stringify({ ok: true, data: { sessionId: 'live-1', dir: liveRecDir, frames: 1, bytes: 1, durationMs: 1 } });
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
      response.end(payload);
    });
  });
  await new Promise((resolveListen) => recServer.listen(0, '127.0.0.1', resolveListen));
  const recPort = recServer.address().port;
  const liveHome = join(workRoot, 'live-home');
  mkdirSync(liveHome, { recursive: true });
  writeFileSync(join(liveHome, 'host-ready.json'), JSON.stringify({
    baseUrl: `http://127.0.0.1:${recPort}`, port: recPort, token: 'live-token',
  }), 'utf8');

  /* 假 llm：caption 立即出字；answer（prompt 里含“用户问题”）分段慢出，便于验证抢占。 */
  const liveStreamCalls = [];
  const liveLlm = {
    listProviders() { return [{ id: 'p2' }]; },
    async listModels() { return [{ id: 'vision', inputModalities: ['text', 'image'] }]; },
    async resolveModelInfo(provider, model) {
      return { provider, id: model, name: model, inputModalities: ['text', 'image'], reasoning: { efforts: [{ id: 'off' }] } };
    },
    stream(request) {
      liveStreamCalls.push(request);
      const prompt = JSON.stringify(request.messages);
      const isAnswer = prompt.includes('用户问题');
      return (async function* generateLive() {
        if (isAnswer) {
          yield { type: 'text-delta', text: '这是' };
          await new Promise((resolveWait) => setTimeout(resolveWait, 140));
          yield { type: 'text-delta', text: '设置' };
          await new Promise((resolveWait) => setTimeout(resolveWait, 140));
          yield { type: 'text-delta', text: '按钮。' };
        } else {
          yield { type: 'text-delta', text: '当前是桌面。' };
        }
        yield { type: 'finish', reason: { kind: 'completed' }, usage: { totalTokens: 42 } };
      })();
    },
  };
  const liveCtx = makeCtx(liveLlm);
  const diagLines = [];
  const bridge = live.registerLiveVision(liveCtx.ctx, { home: liveHome, workspace: workRoot, diag: (line) => diagLines.push(line) });
  const liveControl = liveCtx.routes.get('/dshm-live/control');
  const liveStatus = liveCtx.routes.get('/dshm-live/status');
  check('③d live 会话：注册成功且 supported', bridge?.supported === true);
  const liveAuth = { 'x-dshm-token': 'live-token' };
  const livePost = (body) => fakeReq({
    method: 'POST', headers: { ...liveAuth, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });

  const startedLive = await invoke(liveControl, livePost({ action: 'start', fps: 2 }));
  check('③d start 成功并 active=true',
    startedLive.json.ok === true && startedLive.json.active === true,
    JSON.stringify({ ok: startedLive.json?.ok, active: startedLive.json?.active, code: startedLive.json?.code }));
  check('③d start 录制显式带 digest:true（变化门控走 ROI sidecar）',
    recStartArgs[0]?.digest === true && recStartArgs[0]?.fps === 2,
    JSON.stringify(recStartArgs[0]));

  /* ask 无帧 → no_frame（不发起模型请求、不预扣预算） */
  const callsBeforeNoFrame = liveStreamCalls.length;
  const askNoFrame = await invoke(liveControl, livePost({ action: 'ask', text: '屏幕上是什么' }));
  check('ask 无已确认帧 ⇒ no_frame',
    askNoFrame.json.ok === false && askNoFrame.json.code === 'no_frame',
    JSON.stringify({ ok: askNoFrame.json?.ok, code: askNoFrame.json?.code }));
  check('ask 无帧不发起模型请求', liveStreamCalls.length === callsBeforeNoFrame,
    `${callsBeforeNoFrame} -> ${liveStreamCalls.length}`);

  /* 写入一帧 + sidecar，等待 caption 提交 */
  writeFileSync(join(liveRecDir, 'frame-0000.jpeg'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1024, 9)]));
  writeFileSync(join(liveRecDir, 'frame-0000.digest'), 'DIGEST-FRAME0', 'utf8');
  const committed = await waitFor(() => bridge.status().committedFrameId >= 1, 4000);
  check('③d caption 帧被提交（committedFrameId>=1）', committed === true, bridge.status().committedFrameId);
  check('③d caption finish usage 校正预算（42 tokens，而非只留预扣）',
    bridge.status().budget.usedMinute === 42 && bridge.status().budget.usedSession === 42,
    JSON.stringify(bridge.status().budget));
  check('③d 消费后帧文件被删除', existsSync(join(liveRecDir, 'frame-0000.jpeg')) === false);
  check('③d 消费后 sidecar 被删除', existsSync(join(liveRecDir, 'frame-0000.digest')) === false);

  /* ask 正常 → 流式回答 */
  const ask1 = await invoke(liveControl, livePost({ action: 'ask', text: '这个按钮在哪' }));
  check('③d ask 有帧 ⇒ ok=true 且 answerSeq 递增',
    ask1.json.ok === true && ask1.json.answerSeq >= 1,
    JSON.stringify({ ok: ask1.json?.ok, seq: ask1.json?.answerSeq, code: ask1.json?.code }));
  check('③d ask 请求带 image 块并使用 answer 上限 400',
    liveStreamCalls.some((request) => JSON.stringify(request.messages).includes('用户问题')
      && request.maxTokens === 400
      && request.messages[0].content.some((block) => block.type === 'image')));
  await waitFor(() => bridge.status().answerDone === true, 4000);
  check('③d 回答聚合与完成标记',
    bridge.status().answerDone === true && bridge.status().answerText.includes('设置按钮'),
    JSON.stringify({ done: bridge.status().answerDone, text: bridge.status().answerText }));

  /* 新 ask 抢占旧 answer（旧答案未完成即被 abort） */
  const preemptBefore = bridge.status().metrics.answerPreempts;
  const askA = await invoke(liveControl, livePost({ action: 'ask', text: '先看左边' }));
  await new Promise((resolveWait) => setTimeout(resolveWait, 60));
  const askB = await invoke(liveControl, livePost({ action: 'ask', text: '这次看右边' }));
  await waitFor(() => bridge.status().answerDone === true, 4000);
  check('③d 新问题抢占旧 answer（answerPreempts 递增）',
    bridge.status().metrics.answerPreempts > preemptBefore && askA.json.ok === true && askB.json.ok === true,
    `${preemptBefore} -> ${bridge.status().metrics.answerPreempts}`);

  /* 审计：观察日志与状态快照都不含用户提问原文 */
  const observationsNow = bridge.observations();
  check('③d 观察日志含 answer 摘要', observationsNow.some((entry) => entry.kind === 'answer'),
    JSON.stringify(observationsNow.map((entry) => entry.kind)));
  check('③d 观察日志不含用户提问正文',
    observationsNow.every((entry) => !entry.text.includes('这个按钮在哪') && !entry.text.includes('先看左边')),
    JSON.stringify(observationsNow.map((entry) => entry.text)));
  check('③d 状态快照不含用户提问正文',
    !JSON.stringify(bridge.status()).includes('这个按钮在哪'));

  /* 预算暂停：压到已用量以下 → 不再派发新帧；提高上限 → 自动恢复 */
  await invoke(liveControl, livePost({ action: 'setBudget', minuteLimit: 1 }));
  check('③d 预算压到已用量以下 ⇒ paused/budget',
    bridge.status().paused === true && bridge.status().pauseReason === 'budget',
    JSON.stringify({ paused: bridge.status().paused, reason: bridge.status().pauseReason }));
  check('③d 预算暂停给出可展示 notice',
    bridge.status().notice.length > 0 && bridge.status().budget.notice.length > 0,
    bridge.status().notice);
  const requestsBeforePause = bridge.status().metrics.requests;
  const suppressedBefore = bridge.status().metrics.suppressed;
  writeFileSync(join(liveRecDir, 'frame-0001.jpeg'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1024, 11)]));
  await new Promise((resolveWait) => setTimeout(resolveWait, 700));
  check('③d 暂停期间不再派发新帧（requests 不增）',
    bridge.status().metrics.requests === requestsBeforePause,
    `${requestsBeforePause} -> ${bridge.status().metrics.requests}`);
  check('③d 暂停期间抑制计数增长',
    bridge.status().metrics.suppressed > suppressedBefore,
    `${suppressedBefore} -> ${bridge.status().metrics.suppressed}`);
  await invoke(liveControl, livePost({ action: 'setBudget', minuteLimit: 200000 }));
  check('③d 提高预算上限后自动解除预算暂停',
    bridge.status().paused === false, JSON.stringify({ paused: bridge.status().paused, reason: bridge.status().pauseReason }));

  /* 敏感护栏：CUA 已知 app_ref 命中即暂停，需显式 resume */
  const sensitive = bridge.noteCuaToolCall('computer_click', { app_ref: { bundle_id: 'com.icbc.test' } });
  check('③d 敏感 app_ref 命中类别', sensitive.category === 'banking', JSON.stringify(sensitive));
  check('③d 敏感命中 ⇒ 暂停并提示',
    bridge.status().paused === true && bridge.status().pauseReason === 'sensitive'
    && bridge.status().notice.includes('高风险'),
    JSON.stringify({ paused: bridge.status().paused, reason: bridge.status().pauseReason, notice: bridge.status().notice }));
  const requestsBeforeSensitive = bridge.status().metrics.requests;
  writeFileSync(join(liveRecDir, 'frame-0002.jpeg'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1024, 13)]));
  await new Promise((resolveWait) => setTimeout(resolveWait, 700));
  check('③d 敏感暂停期间不发送敏感帧（requests 不增）',
    bridge.status().metrics.requests === requestsBeforeSensitive,
    `${requestsBeforeSensitive} -> ${bridge.status().metrics.requests}`);
  const resumed = await invoke(liveControl, livePost({ action: 'resume' }));
  check('③d 显式 resume 后恢复派发',
    resumed.json.ok === true && resumed.json.paused === false,
    JSON.stringify({ ok: resumed.json?.ok, paused: resumed.json?.paused }));

  /* 诊断行只含计数/错误码，不含帧字节或用户正文 */
  check('③d 诊断行存在且不含提问正文',
    diagLines.length > 0 && diagLines.every((line) => !line.includes('这个按钮在哪')));

  /* 停止：回到 idle、清理残留帧 */
  writeFileSync(join(liveRecDir, 'frame-0009.jpeg'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(512, 17)]));
  const stoppedLive = await invoke(liveControl, livePost({ action: 'stop' }));
  check('③d stop 回到 idle 并清空输出',
    stoppedLive.json.active === false && stoppedLive.json.phase === 'idle'
    && stoppedLive.json.visionText === '' && stoppedLive.json.answerText === '',
    JSON.stringify({ active: stoppedLive.json?.active, phase: stoppedLive.json?.phase }));
  check('③d 停止后临时帧目录无残留帧',
    require('node:fs').readdirSync(liveRecDir).filter((name) => name.startsWith('frame-')).length === 0,
    require('node:fs').readdirSync(liveRecDir).join(','));

  bridge.dispose();
  await new Promise((resolveClose) => recServer.close(resolveClose));
} catch (error) {
  check('③d US3/US4 完整会话未抛出异常', false, error && error.stack ? error.stack : String(error));
} finally {
  process.env.DSHM_DEVICE_FORM = oldEnv.form === undefined ? 'desktop' : oldEnv.form;
  process.env.DSHM_ENTRY_MODULE = oldEnv.module === undefined ? 'entry' : oldEnv.module;
  if (oldEnv.pc === undefined) delete process.env.DSHM_PC_MODE; else process.env.DSHM_PC_MODE = oldEnv.pc;
}

/* ————————————————————— ③e 悬浮条回退/播报契约（静态断言） ————————————————————— */

{
  const overlayText = read('platform/src/main/ets/companion/CompanionOverlay.ets');
  const liveText = read('hostcore/app/dshm-live-vision.cjs');
  check('悬浮条 sendAsk 走 live ask', overlayText.includes('postLiveAsk(text)'));
  check('悬浮条含 no_frame/not_ready/model_failed 回退分支',
    overlayText.includes('liveAskShouldFallback')
    && overlayText.includes("code === 'no_frame'")
    && overlayText.includes("code === 'not_ready'")
    && overlayText.includes("code === 'model_failed'"));
  check('悬浮条回退后仍调用既有伴随提问',
    overlayText.includes("postControl('ask', this.mode, text)"));
  check('悬浮条 visionOn 才走 live 提问', overlayText.includes('if (this.visionOn) {\n      this.stopVisionSpeech();'));
  check('悬浮条回答优先于 caption 显示',
    overlayText.indexOf('if (this.visionAnswer.length > 0)') > 0
    && overlayText.indexOf('if (this.visionAnswer.length > 0)') < overlayText.indexOf('if (this.visionText.length > 0)'));
  check('悬浮条播报默认关闭且仅 answer 播报',
    overlayText.includes('@State private visionSpeech: boolean = false;')
    && overlayText.includes('if (live.answerDone === true'));
  check('悬浮条 stop/新问题都会打断旧 answer',
    overlayText.includes('postLiveStopAnswer')
    && overlayText.includes('postLiveAsk(text)'));
  check('悬浮条视觉关闭时不发 speak setSpeech（仅 start 成功后同步一次）',
    overlayText.includes('await this.postLiveSpeech(false);'));
  check('视觉回答播报按句流式入队（不重复起整段 TTS）',
    overlayText.includes('feedVisionSpeech') && overlayText.includes('visionSpeechQueue')
    && overlayText.includes('pumpVisionSpeechQueue'));
  const prefsText = read('platform/src/main/ets/system/LocalPrefs.ets');
  check('Token 限额开关与数值已持久化到 LocalPrefs',
    prefsText.includes('PREF_KEY_LIVE_BUDGET_ENABLED') && prefsText.includes('PREF_KEY_LIVE_BUDGET_MINUTE')
    && prefsText.includes('loadLiveBudgetEnabled') && prefsText.includes('saveLiveBudgetEnabled')
    && prefsText.includes('loadLiveBudgetMinute') && prefsText.includes('saveLiveBudgetMinute'));
  check('悬浮条 Token 限额入口整合到 MOSS 设置页并接入面板',
    overlayText.includes("Text(this.budgetEnabled ? '限额·开' : '限额·关')")
    && overlayText.includes('this.budgetPanel()') && overlayText.includes('this.settingsBar()')
    && overlayText.includes('if (this.settingsOpen)') && !overlayText.includes('this.budgetOpen'));
  const mainText = read('hostcore/app/main.js');
  const cuaText = read('hostcore/app/dshm-computer-control.cjs');
  check('P1-6 实时视觉向 CUA 共享最新已确认帧（main 接线 + adoptLiveFrame）',
    overlayText.includes('latestConfirmedFrame') || (liveText.includes('latestConfirmedFrame')
      && mainText.includes('liveFrameProvider') && cuaText.includes('adoptLiveFrame')
      && cuaText.includes('live-vision') && cuaText.includes('reuse_live_frame')),
    '最新帧共享链路缺失');
  check('P1-3 录制帧缩放 1280 并写 meta.json',
    read('entry/src/main/ets/computercontrol/ComputerControlService.ets').includes('meta.json')
    && read('entry/src/main/ets/computercontrol/ComputerControlService.ets').includes('metaWritten')
    && liveText.includes('readRecordingMeta'),
    '录制帧缩放/meta 共享缺失');
  check('悬浮条提供每分钟 Token 限额开关与滑杆调节并下发 setBudget',
    overlayText.includes('toggleBudgetEnabled')
    && overlayText.includes('Slider({ value: this.budgetMinuteLimit')
    && overlayText.includes('LIVE_BUDGET_MIN') && overlayText.includes('LIVE_BUDGET_MAX')
    && overlayText.includes('postLiveBudget')
    && overlayText.includes('minuteLimitEnabled: enabled'));
}

/* ————————————————————— 汇总 ————————————————————— */

rmSync(workRoot, { recursive: true, force: true });

if (failures.length === 0) {
  console.log(`PASS check-live-vision（${checks} 项断言全部通过）`);
  process.exit(0);
}
console.error(`FAIL check-live-vision（${failures.length}/${checks} 项失败）`);
for (const failure of failures) console.error(`  - ${failure}`);
process.exit(1);
