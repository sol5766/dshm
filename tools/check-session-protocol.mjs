#!/usr/bin/env node
/**
 * 门禁：会话语义（P0-2）—— 四条契约必须同时存在于代码与模型两侧。
 *
 * 为什么需要两条腿：
 *   · **代码侧**（`appstate/.../SessionHub.ets`）是运行时的真实实现，`session/follow` 丢帧、
 *     重复投递、旧世代迟到帧这三类故障只有在真机上才复现，静态读代码最容易漏看；
 *   · **模型侧**（本文件的 `applyFrame`）把四条规则写成可执行的最小状态机，用注入故障的方式
 *     证明"规则真的能挡住那四类问题"。代码侧被改坏、或模型被改坏，都会让这个门禁变红。
 *
 * 四条契约（来自对 `ds-harness` 的实测与 dsh-Go 的实现对照）：
 *   1. **每世代先快照**：任何 event 之前必须有一次 snapshot，否则轨迹没有基线；
 *   2. **seq 严格递增**：`seq <= last` 是重复投递（幂等丢弃），`seq > last+1` 是丢帧（重新快照）；
 *   3. **旧世代迟到帧丢弃**：重开流后旧闭包里的帧不得写入新轨迹；
 *   4. **请求幂等**：发送结果未知时重试必须复用同一个 `requestId`；审批应答必须原样带回 `eventId`。
 *
 * 用法：`node tools/check-session-protocol.mjs`（退出码 0 = 合规）
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const HUB = 'appstate/src/main/ets/store/SessionHub.ets';

const problems = [];
const passed = [];

/* ───────────────────────── 代码侧 ───────────────────────── */
if (!existsSync(join(ROOT, HUB))) {
  problems.push(`缺少 ${HUB}`);
} else {
  const src = readFileSync(join(ROOT, HUB), 'utf8');
  const require = (needle, label) => {
    if (src.includes(needle)) passed.push(label);
    else problems.push(`${label}：${HUB} 里找不到「${needle}」`);
  };

  require('this.followAwaitingSnapshot', '① 快照前置守卫');
  require('frameSeq > this.followLastSeq + 1', '② 断层判据（seq 跳号）');
  require('frameSeq <= this.followLastSeq', '② 重复帧幂等丢弃');
  require('maxSeqOfRecords(records)', '② 快照后对齐 lastSeq');
  require('epoch !== this.followEpoch', '③ 旧世代帧丢弃');
  require('this.followResyncs >= 3', '③ 重同步限流（防死循环）');
  require('sendPromptNow(entry.requestId', '④ 重试复用 requestId');
  require('resolvePendingById(eventId', '④ 审批按 eventId 幂等');
  require("args['eventId'] = eventId", '④ 应答原样带回 eventId');

  /* 反例：重试路径不允许重新 mint 一个 requestId（那会产生重复消息）。 */
  if (/sendPromptNow\(\s*mintRequestId\(\)/.test(src)) {
    problems.push('④ 重试路径重新生成了 requestId：发送结果未知时会产生重复消息');
  }
  /* 反例：不得用「丢掉整条轨迹」来掩盖断层（那会让用户看到空白）。 */
  if (/requestFollowResync[\s\S]{0,200}this\.trajectoryList = \[\]/.test(src)) {
    problems.push('② resync 里清空了轨迹：应当以新快照替换，而不是先清空再等');
  }
}

/* ───────────────────────── 模型侧 ───────────────────────── */
/** 最小状态机：只实现四条契约，参数化以便注入故障。 */
function createModel() {
  return { awaitingSnapshot: true, lastSeq: -1, resyncs: 0, accepted: [], dropped: [], gaveUp: false };
}

function applyFrame(state, frame) {
  if (state.gaveUp) return 'gave-up';
  if (frame.epoch !== undefined && frame.epoch !== state.epoch) return 'stale';
  if (frame.type === 'snapshot') {
    state.awaitingSnapshot = false;
    state.lastSeq = frame.lastSeq ?? -1;
    state.accepted.push('snapshot');
    return 'snapshot';
  }
  if (state.awaitingSnapshot) {
    state.resyncs += 1;
    if (state.resyncs >= 3) state.gaveUp = true;
    return 'resync';
  }
  if (frame.seq <= state.lastSeq) {
    state.dropped.push(frame.seq);
    return 'duplicate';
  }
  if (state.lastSeq >= 0 && frame.seq > state.lastSeq + 1) {
    state.resyncs += 1;
    state.awaitingSnapshot = true;
    if (state.resyncs >= 3) state.gaveUp = true;
    return 'resync';
  }
  state.lastSeq = frame.seq;
  state.accepted.push(frame.seq);
  return 'accepted';
}

const cases = [];
const t = (name, fn) => cases.push({ name, fn });

t('快照之后的连续事件被接受', () => {
  const s = createModel();
  s.epoch = 1;
  assert(applyFrame(s, { type: 'snapshot', lastSeq: 5, epoch: 1 }) === 'snapshot', 'snapshot');
  assert(applyFrame(s, { type: 'event', seq: 6, epoch: 1 }) === 'accepted', 'seq 6');
  assert(applyFrame(s, { type: 'event', seq: 7, epoch: 1 }) === 'accepted', 'seq 7');
});

t('重复投递被幂等丢弃', () => {
  const s = createModel();
  s.epoch = 1;
  applyFrame(s, { type: 'snapshot', lastSeq: 5, epoch: 1 });
  applyFrame(s, { type: 'event', seq: 6, epoch: 1 });
  assert(applyFrame(s, { type: 'event', seq: 6, epoch: 1 }) === 'duplicate', 'dup 6');
  assert(s.accepted.length === 2, '重复帧没有进入轨迹');
});

t('seq 跳号触发重新快照', () => {
  const s = createModel();
  s.epoch = 1;
  applyFrame(s, { type: 'snapshot', lastSeq: 5, epoch: 1 });
  assert(applyFrame(s, { type: 'event', seq: 9, epoch: 1 }) === 'resync', 'gap 5→9');
  assert(s.awaitingSnapshot === true, 'resync 后重新等待快照');
});

t('快照之前的事件触发重新快照', () => {
  const s = createModel();
  s.epoch = 1;
  assert(applyFrame(s, { type: 'event', seq: 6, epoch: 1 }) === 'resync', 'event-before-snapshot');
});

t('旧世代迟到帧被丢弃', () => {
  const s = createModel();
  s.epoch = 2;
  assert(applyFrame(s, { type: 'event', seq: 6, epoch: 1 }) === 'stale', 'old epoch');
  assert(s.accepted.length === 0, '旧世代帧没有写入');
});

t('反复失序有限流，不会无限重连', () => {
  const s = createModel();
  s.epoch = 1;
  applyFrame(s, { type: 'event', seq: 6, epoch: 1 });  // resync 1
  applyFrame(s, { type: 'event', seq: 6, epoch: 1 });  // resync 2
  applyFrame(s, { type: 'event', seq: 6, epoch: 1 });  // resync 3 → gaveUp
  assert(s.gaveUp === true, '达到上限后停止重试');
  assert(applyFrame(s, { type: 'snapshot', lastSeq: 1, epoch: 1 }) === 'gave-up', '放弃后不再接受任何帧');
});

function assert(cond, label) {
  if (!cond) throw new Error(`模型断言失败：${label}`);
}

console.log('# 会话语义门禁（P0-2）');
for (const { name, fn } of cases) {
  try {
    fn();
    console.log('  PASS  ' + name);
  } catch (e) {
    problems.push(`${name}：${e.message}`);
    console.error('  FAIL  ' + name + ' — ' + e.message);
  }
}

if (problems.length === 0) {
  for (const line of passed) console.log('  PASS  ' + line);
  console.log(`PASS 代码侧 ${passed.length} 条契约 + 模型侧 ${cases.length} 个故障注入用例。`);
  process.exit(0);
}
for (const p of problems) console.error('  FAIL  ' + p);
process.exit(1);
