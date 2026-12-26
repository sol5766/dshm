'use strict';
/*
 * DSHM 实时屏幕视觉（伪全双工复刻）—— 宿主侧模块（2026-12-25）。
 *
 * 目标：串行消费现有屏幕帧流 → 变化门控 → 8 路并发 lane 共享同一份不可变任务前缀
 * 与单写者观察日志 → 逐帧 `llm.stream`（方案 A）→ 最新帧优先抢占 → 流式结果回悬浮条。
 * token 预算闸常开；敏感界面暂停/遮罩；全程只读，不执行任何写操作。
 *
 * ===== 本文件的行为边界（默认关闭，绝不偷偷跑）=====
 *   · 仅 entry / 2in1（含双形态平板 PC 模式）启用；其他形态路由照常注册，
 *     但一律返回 { ok: true, supported: false }，不启动采样、不发起模型请求。
 *   · 加载（require）本文件**没有任何副作用**：不写盘、不起定时器、不读 host-ready.json。
 *     所有动作只在 registerLiveVision(ctx, options) 被调用、且控制端点收到 start 之后才发生。
 *   · 不改核心归档（zip/core），不新增系统权限；帧只落临时目录、消费后立即删除。
 *   · 只读感知：本模块不调用任何 computer_click / type / drag / paste / key 等写工具。
 *
 * ===== 路由（仅本机回环 + host token，独立常量，不改既有接口）=====
 *   GET  /dshm-live/status    当前快照（active/phase/fps/model/budget/metrics/...）
 *   POST /dshm-live/control   { action: 'start'|'stop'|'probe'|'setBudget'|'setSpeech'|'status' }
 *
 * ===== 复刻要点（对应 spec/plan）=====
 *   · R1 方案 A：lane 直接 `ctx.get('llm').stream()`，不建会话、不挂工具；
 *   · R2 模型解析：只读当前默认模型（agentDefaultModel/agents/sessionController），
 *     校验 inputModalities 含 image，支持时选 reasoningEffort:'off'；
 *     绝不调用 sessionController.selectModel（避免污染全局默认）；
 *   · R3 帧门控：录制侧可选 digest sidecar（US2 落点，本文件预留读取）；
 *   · R4 状态轮询端点，不新增长连接；
 *   · R6 token 预算：预扣 + finish usage 校正 + 80% 降级 / 100% 暂停。
 *
 * 本轮（Setup + Foundational）已落地：平台门控、回环/token 校验、64KB 请求体限制、
 * 内存状态、模型解析、probe 真实流式请求、CUA 录制客户端与帧目录增量消费、
 * token 预算账本、共享上下文构建、状态/控制端点骨架。
 * 8 路 lane pool 与 latest-wins 聚合留待 US1（T012+），届时只在本文件内接线。
 */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

/*
 * 敏感类别护栏（T029）：**复用** `dshm-computer-control.cjs` 导出的 `sensitiveCategoryOf`
 * 与 `normalizeSettings`，不在这里再维护一份应用名单。
 * 加载本文件仍无副作用（只是拿到函数引用）；两者都在同一 resfile 快照里，正常可用。
 */
let controlHelpers = null;
try { controlHelpers = require('./dshm-computer-control.cjs'); } catch { controlHelpers = null; }

/* ————————————————————————— 常量 ————————————————————————— */

const MAX_BODY_BYTES = 64 * 1024;
const MAX_PROBE_IMAGE_BYTES = 8 * 1024 * 1024;
const DEFAULT_FPS = 2;
const MIN_FPS = 1;
const MAX_FPS = 5;
const LANE_COUNT = 8;
/** 队列上限：满载时最多保留 2 个待处理帧，再多丢最旧（FR-002/FR-006）。 */
const LANE_MAX_QUEUE = 2;
/** 每 lane 的单帧 deadline（毫秒）：超时 abort，释放通道给最新帧（plan R5）。 */
const LANE_DEADLINE_MS = 4000;
/** 每 lane prompt 里携带的“已接受观察”条数（K）。 */
const OBSERVATION_WINDOW = 4;
/** 每 lane prompt 里最多携带的图片数（spec: 最多 2 图）。 */
const MAX_LANE_IMAGES = 2;
const CAPTION_MAX_TOKENS = 120;
const ANSWER_MAX_TOKENS = 400;
/** answer lane 的硬 deadline（毫秒）：超时 abort，避免一个问题长期占着通道。 */
const ANSWER_DEADLINE_MS = 8000;
/** 预算降级后的派发最小间隔（80% → 1fps，即 1000ms 一帧）。 */
const DEGRADED_MIN_INTERVAL_MS = 1000;
/** 内存里最多保留几帧图片字节，供 answer lane 取“最新已提交帧”。 */
const FRAME_IMAGE_CACHE = 4;
/** 录制侧单 session 上限 300 帧；到 280 帧由宿主 stop→start 无缝续接。 */
const RECORD_MAX_FRAMES = 300;
const RECORD_RESTART_AT = 280;
const RECORD_POLL_MS = 200;
const PROBE_TIMEOUT_MS = 30000;
const MAX_METRIC_SAMPLES = 200;

const BUDGET_DEFAULTS = Object.freeze({
  minuteLimitEnabled: true,
  minuteLimit: 120000,
  sessionLimit: 1500000,
  degradeRatio: 0.8,
  pauseRatio: 1,
});

/** 端点契约里的可展示错误码（plan.md §Contracts 2）。 */
const LIVE_ERROR_CODES = Object.freeze([
  'unsupported',
  'not_ready',
  'no_frame',
  'image_unsupported',
  'budget_paused',
  'sensitive_paused',
  'record_failed',
  'model_failed',
  'bad_action',
  'invalid_request',
]);

/**
 * 不可变 system 前缀（共享上下文的一部分）。
 * 任何 lane 都不得改写它；appendObservation 只追加“已接受观察”，不碰这里。
 */
const SYSTEM_PROMPT_PREFIX = [
  '你是 DSHM 的「实时屏幕视觉」通道，唯一职责是只读地理解用户当前屏幕。',
  '你能看到的只有随消息附带的屏幕截图，以及此前被聚合器接受过的观察摘要；不要假设截图之外的事实。',
  '安全规则：绝不执行点击、输入、拖拽、滚动、发送等任何写操作；绝不索取或复述密码、验证码、支付信息；遇到敏感界面只描述“这是一个需要用户自行操作的界面”。',
  '输出契约：只输出简体中文，1–2 句、不超过 40 字；先说“发生了什么/处于什么状态”，必要时给一句不越权的提示；不要复述规则、不要编号、不要 Markdown。',
  '任务说明：画面可能是连续变化的，你只负责当前这一帧时间片；如果画面与上一条观察一致，就只说明“界面无变化”。',
].join('\n');

/* ————————————————————————— 纯函数：错误与文本 ————————————————————————— */

function liveError(code, message) {
  const error = new Error(String(message || code || 'live vision error'));
  error.code = String(code || 'internal');
  return error;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function truncate(text, max) {
  const value = String(text === undefined || text === null ? '' : text);
  if (value.length <= max) return value;
  return value.slice(0, max) + '…';
}

function positiveNumber(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function clampFps(value) {
  const fps = positiveNumber(value, DEFAULT_FPS);
  return Math.min(MAX_FPS, Math.max(MIN_FPS, Math.round(fps)));
}

function nowMs() {
  return Date.now();
}

/* ————————————————————————— 纯函数：平台门控与鉴权 ————————————————————————— */

/**
 * 仅 entry / 2in1（含 PC 模式）支持。手机、平板普通模式、非 entry 安装包都不启用。
 * 与 dshm-companion.cjs / dshm-computer-control.cjs 的判定保持一致。
 */
function liveVisionSupported(env) {
  const source = env || process.env || {};
  const form = String(source.DSHM_DEVICE_FORM || '').trim().toLowerCase();
  const entryModule = String(source.DSHM_ENTRY_MODULE || '').trim().toLowerCase();
  const pcMode = String(source.DSHM_PC_MODE || '').trim() === '1';
  return (form === 'desktop' || pcMode) && entryModule === 'entry';
}

/** 只接受本机回环请求（域名/IP/来源/跨站标记四层校验）。 */
function isLoopbackRequest(request) {
  if (!request || !request.headers) return false;
  const host = String(request.headers.host || '');
  if (!/^127\.0\.0\.1:\d+$/.test(host)) return false;
  const remote = request.socket && request.socket.remoteAddress;
  if (!['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(remote)) return false;
  if (request.headers.origin && request.headers.origin !== `http://${host}`) return false;
  if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) return false;
  return true;
}

/** 从 header 或 query 取 token（与 companion / CUA 读法一致）。 */
function requestTokenFrom(request) {
  if (!request || !request.headers) return '';
  const header = typeof request.headers['x-dshm-token'] === 'string' ? request.headers['x-dshm-token'] : '';
  if (header.length > 0) return header;
  try {
    return new URL(request.url || '/', 'http://localhost').searchParams.get('token') || '';
  } catch { return ''; }
}

/** 时序安全比较：长度不同直接失败，否则逐字符累计异或差。 */
function constantTimeEqual(expected, provided) {
  const left = String(expected === undefined || expected === null ? '' : expected);
  const right = String(provided === undefined || provided === null ? '' : provided);
  if (left.length === 0 || right.length !== left.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

/** 读取 home/host-ready.json 的 token 与端口（热读取：宿主重启换 token 后自动跟随）。 */
function readHostReady(home) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(home, 'host-ready.json'), 'utf8'));
    if (!isPlainObject(parsed)) return null;
    const token = typeof parsed.token === 'string' ? parsed.token : '';
    let port = Number.isInteger(parsed.port) && parsed.port > 0 ? parsed.port : 0;
    if (port === 0) {
      try {
        const url = new URL(String(parsed.baseUrl || parsed.url || ''));
        const parsedPort = Number(url.port);
        if (Number.isInteger(parsedPort) && parsedPort > 0) port = parsedPort;
      } catch { port = 0; }
    }
    if (token.length === 0 || port === 0) return null;
    return { token, port };
  } catch { return null; }
}

/** 读取请求体并解析 JSON 对象；超限立刻中止（不把大 body 读进内存）。 */
async function readJsonBody(request, limit) {
  const max = positiveNumber(limit, MAX_BODY_BYTES);
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString('utf8');
    if (Buffer.byteLength(body) > max) throw liveError('invalid_request', 'body too large');
  }
  let parsed;
  try {
    parsed = JSON.parse(body || '{}');
  } catch {
    throw liveError('invalid_request', 'body must be valid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw liveError('invalid_request', 'body must be a JSON object');
  }
  return parsed;
}

/* ————————————————————————— 纯函数：token 估算与预算账本 ————————————————————————— */

/** 文本 token 粗估：中日韩字符按 1 token/字，其他按 4 字符/token。 */
function estimateTokens(text) {
  const value = String(text === undefined || text === null ? '' : text);
  if (value.length === 0) return 0;
  let wide = 0;
  for (const char of value) {
    const code = char.codePointAt(0);
    if (code > 0x2e80) wide += 1;
  }
  const narrow = value.length - wide;
  return Math.max(1, wide + Math.ceil(narrow / 4));
}

/** 图片 token 粗估：底板开销 + 按字节线性增长（只用于预扣，finish usage 会校正）。 */
function estimateImageTokens(bytes) {
  const size = positiveNumber(bytes, 0);
  if (size === 0) return 0;
  return Math.ceil(85 + (size / 1024) * 8);
}

/**
 * 单次请求的预扣成本。
 * @param {{ text?: string, textChars?: number, imageBytes?: number, maxTokens?: number }} input
 * @returns {{ inputTokens: number, outputTokens: number, totalTokens: number }}
 */
function estimateRequestTokens(input) {
  const opts = input || {};
  const chars = typeof opts.textChars === 'number' && opts.textChars >= 0
    ? opts.textChars
    : String(opts.text || '').length;
  const textTokens = typeof opts.text === 'string' ? estimateTokens(opts.text) : Math.ceil(chars / 4);
  const imageTokens = estimateImageTokens(opts.imageBytes);
  const outputTokens = Math.max(0, Math.round(positiveNumber(opts.maxTokens, 0)));
  const inputTokens = textTokens + imageTokens;
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
}

function createBudgetLedger(options) {
  const opts = options || {};
  const now = typeof opts.now === 'number' ? opts.now : 0;
  return {
    minuteLimitEnabled: opts.minuteLimitEnabled !== false,
    minuteLimit: Math.round(positiveNumber(opts.minuteLimit, BUDGET_DEFAULTS.minuteLimit)),
    sessionLimit: Math.round(positiveNumber(opts.sessionLimit, BUDGET_DEFAULTS.sessionLimit)),
    usedMinute: 0,
    usedSession: 0,
    windowStart: now,
    degraded: false,
    paused: false,
    notice: '',
  };
}

/** 分钟窗口滚动（60s 一轮），返回是否发生了滚动。 */
function rollBudgetWindow(ledger, now) {
  if (!ledger) return false;
  const at = typeof now === 'number' ? now : 0;
  if (at - ledger.windowStart < 60000) return false;
  ledger.windowStart = at;
  ledger.usedMinute = 0;
  return true;
}

/** 由用量比重新计算 degraded / paused / notice。 */
function refreshBudgetFlags(ledger) {
  const minuteActive = ledger.minuteLimitEnabled !== false && ledger.minuteLimit > 0;
  const minuteRatio = minuteActive ? ledger.usedMinute / ledger.minuteLimit : 0;
  const sessionRatio = ledger.sessionLimit > 0 ? ledger.usedSession / ledger.sessionLimit : 0;
  const ratio = Math.max(minuteRatio, sessionRatio);
  ledger.degraded = ratio >= BUDGET_DEFAULTS.degradeRatio;
  ledger.paused = ratio >= BUDGET_DEFAULTS.pauseRatio;
  ledger.notice = ledger.paused
    ? '实时视觉已暂停：本分钟或本次会话的 token 预算已用尽'
    : (ledger.degraded ? '实时视觉已降级：token 预算接近上限，采样率降到 1 帧/秒' : '');
  return ledger;
}

/**
 * 派发前预扣：已暂停则拒绝；否则先记账再刷新阈值。
 * @returns {{ allowed: boolean, paused: boolean, degraded: boolean, cost: number, reason: string }}
 */
function budgetPrecharge(ledger, cost, now) {
  if (!ledger) return { allowed: false, paused: true, degraded: false, cost: 0, reason: 'budget_paused' };
  rollBudgetWindow(ledger, now);
  if (ledger.paused) {
    return { allowed: false, paused: true, degraded: true, cost: 0, reason: 'budget_paused' };
  }
  const amount = Math.max(0, Math.round(positiveNumber(cost, 0)));
  ledger.usedMinute += amount;
  ledger.usedSession += amount;
  refreshBudgetFlags(ledger);
  return {
    allowed: true,
    paused: ledger.paused,
    degraded: ledger.degraded,
    cost: amount,
    reason: ledger.paused ? 'budget_paused' : (ledger.degraded ? 'budget_degraded' : ''),
  };
}

/**
 * finish 块带 usage 时按实际校正（先扣预扣值，再加实际值）。
 * @returns {{ applied: boolean, actual: number, delta: number }}
 */
function budgetSettle(ledger, precharged, usage, now) {
  if (!ledger) return { applied: false, actual: 0, delta: 0 };
  const charged = Math.max(0, Math.round(positiveNumber(precharged, 0)));
  const actual = usageTotalTokens(usage);
  if (!(actual > 0)) return { applied: false, actual: 0, delta: 0 };
  rollBudgetWindow(ledger, now);
  const delta = actual - charged;
  ledger.usedMinute = Math.max(0, ledger.usedMinute + delta);
  ledger.usedSession = Math.max(0, ledger.usedSession + delta);
  refreshBudgetFlags(ledger);
  return { applied: true, actual, delta };
}

/** 从 finish/usage 里取总 token（多种字段名兼容，取不到返回 0）。 */
/** 未实际发出的请求退还预扣（队列丢弃 / 启动竞态），避免预算虚高。 */
function budgetRefund(ledger, precharged, now) {
  if (!ledger) return { refunded: 0 };
  const value = Math.max(0, Math.round(positiveNumber(precharged, 0)));
  if (value === 0) return { refunded: 0 };
  rollBudgetWindow(ledger, typeof now === 'number' ? now : 0);
  ledger.usedMinute = Math.max(0, ledger.usedMinute - value);
  ledger.usedSession = Math.max(0, ledger.usedSession - value);
  refreshBudgetFlags(ledger);
  return { refunded: value };
}

function usageTotalTokens(usage) {
  if (!isPlainObject(usage)) return 0;
  const direct = positiveNumber(usage.totalTokens, 0) || positiveNumber(usage.total_tokens, 0);
  if (direct > 0) return Math.round(direct);
  const input = positiveNumber(usage.inputTokens, 0) || positiveNumber(usage.input_tokens, 0)
    || positiveNumber(usage.promptTokens, 0);
  const output = positiveNumber(usage.outputTokens, 0) || positiveNumber(usage.output_tokens, 0)
    || positiveNumber(usage.completionTokens, 0);
  return Math.round(input + output);
}

function budgetSnapshot(ledger, now) {
  if (!ledger) {
    return {
      minuteLimitEnabled: BUDGET_DEFAULTS.minuteLimitEnabled,
      minuteLimit: BUDGET_DEFAULTS.minuteLimit,
      sessionLimit: BUDGET_DEFAULTS.sessionLimit,
      usedMinute: 0,
      usedSession: 0,
      degraded: false,
      paused: false,
      notice: '',
    };
  }
  rollBudgetWindow(ledger, typeof now === 'number' ? now : nowMs());
  refreshBudgetFlags(ledger);
  return {
    minuteLimitEnabled: ledger.minuteLimitEnabled !== false,
    minuteLimit: ledger.minuteLimit,
    sessionLimit: ledger.sessionLimit,
    usedMinute: Math.round(ledger.usedMinute),
    usedSession: Math.round(ledger.usedSession),
    degraded: ledger.degraded,
    paused: ledger.paused,
    notice: ledger.notice,
  };
}

/** 预算降级后的有效采样率：80% 降到 1fps，100% 由调用方暂停。 */
function effectiveFps(fps, ledger) {
  const base = clampFps(fps);
  if (ledger && ledger.paused) return 0;
  if (ledger && ledger.degraded) return Math.min(base, 1);
  return base;
}

/* ————————————————————————— 纯函数：共享上下文与观察日志 ————————————————————————— */

/** 取 system 前缀（不可变；返回同一字符串常量）。 */
function buildSystemPrompt() {
  return SYSTEM_PROMPT_PREFIX;
}

/**
 * 单写者观察日志：聚合器调用它追加；lane 只读取快照（返回新数组，不改入参）。
 * @param {Array} log 现有日志（不可变使用）
 * @param {{ frameId: number, ts?: number, text: string, kind?: string }} observation
 * @param {number} limit 保留条数
 * @returns {Array} 新日志数组（冻结）
 */
function appendObservation(log, observation, limit) {
  const base = Array.isArray(log) ? log : [];
  if (!isPlainObject(observation)) return Object.freeze(base.slice());
  const frameId = Number.isFinite(observation.frameId) ? Math.round(observation.frameId) : 0;
  const text = truncate(observation.text, 500);
  if (frameId <= 0 || text.length === 0) return Object.freeze(base.slice());
  const kind = observation.kind === 'answer' ? 'answer' : 'caption';
  const entry = Object.freeze({
    frameId,
    ts: Number.isFinite(observation.ts) ? observation.ts : 0,
    text,
    kind,
  });
  const max = Math.round(positiveNumber(limit, 32));
  const next = base.concat([entry]);
  return Object.freeze(next.slice(Math.max(0, next.length - max)));
}

/** 取最近 K 条已接受观察（lane 只读快照，不持有可变引用）。 */
function observationSnapshot(log, limit) {
  const base = Array.isArray(log) ? log : [];
  const max = Math.round(positiveNumber(limit, OBSERVATION_WINDOW));
  return base.slice(Math.max(0, base.length - max));
}

/**
 * 每 lane 的 prompt 布局：system + 最近 K 条已接受观察 + 当前帧（最多 2 图）+ 动态尾部。
 * @param {{ observations?: Array, frames?: Array<{mediaType?: string, data: string}>, tailText?: string }} input
 * @returns {{ system: string, messages: Array }}
 */
function buildLaneMessages(input) {
  const opts = input || {};
  const observations = observationSnapshot(opts.observations, OBSERVATION_WINDOW);
  const frames = Array.isArray(opts.frames) ? opts.frames.slice(0, MAX_LANE_IMAGES) : [];
  const blocks = [];
  const head = observations.length === 0
    ? '目前还没有已确认的观察（这是本次会话的前几帧）。'
    : '已确认的近期观察（旧→新）：\n'
      + observations.map((entry) => `- [帧 ${entry.frameId}] ${truncate(entry.text, 240)}`).join('\n');
  blocks.push({ type: 'text', text: head });
  for (const frame of frames) {
    if (!frame) continue;
    /* 真实核心 llm.stream 需要附件引用；测试/无附件服务时保留 inline base64 兼容。 */
    if (frame.attachment !== undefined && frame.attachment !== null && typeof frame.attachment === 'object') {
      blocks.push({ type: 'image', attachment: frame.attachment });
      continue;
    }
    if (typeof frame.data !== 'string' || frame.data.length === 0) continue;
    blocks.push({
      type: 'image',
      mediaType: typeof frame.mediaType === 'string' && frame.mediaType.length > 0 ? frame.mediaType : 'image/jpeg',
      data: frame.data,
    });
  }
  const tail = typeof opts.tailText === 'string' && opts.tailText.trim().length > 0
    ? opts.tailText.trim()
    : '请用 1 句话（不超过 40 字）说明当前画面发生了什么、处于什么状态。';
  blocks.push({ type: 'text', text: tail });
  return {
    system: SYSTEM_PROMPT_PREFIX,
    messages: [{ role: 'user', content: blocks }],
  };
}

/* ————————————————————————— 纯函数：模型能力判定 ————————————————————————— */

function hasImageModality(modelInfo) {
  if (!isPlainObject(modelInfo)) return false;
  const modalities = modelInfo.inputModalities;
  return Array.isArray(modalities) && modalities.includes('image');
}

/** 模型支持 'off' 档位时返回 'off'，否则返回 undefined（不传，避免被投影/拒绝）。 */
function pickReasoningEffort(modelInfo) {
  if (!isPlainObject(modelInfo)) return undefined;
  const reasoning = modelInfo.reasoning;
  if (!isPlainObject(reasoning) || !Array.isArray(reasoning.efforts)) return undefined;
  const found = reasoning.efforts.some((effort) => effort && effort.id === 'off');
  return found ? 'off' : undefined;
}

/**
 * 纯函数：从 provider→models 目录里挑第一个声明支持 image 的模型。
 * @param {Array<{ id: string, models: Array<{ id: string, inputModalities?: string[] }> }>} catalog
 * @returns {{ provider: string, model: string } | null}
 */
function selectImageModelFromCatalog(catalog) {
  if (!Array.isArray(catalog)) return null;
  for (const provider of catalog) {
    if (!isPlainObject(provider) || typeof provider.id !== 'string' || provider.id.length === 0) continue;
    const models = Array.isArray(provider.models) ? provider.models : [];
    for (const model of models) {
      if (!isPlainObject(model) || typeof model.id !== 'string' || model.id.length === 0) continue;
      const modalities = Array.isArray(model.inputModalities) ? model.inputModalities : [];
      if (modalities.includes('image')) return { provider: provider.id, model: model.id };
    }
  }
  return null;
}

/** 读取录制目录首帧写入的 meta.json（缩放后像素尺寸 + 整屏显示尺寸）；缺失返回 null。 */
function readRecordingMeta(dir) {
  if (typeof dir !== 'string' || dir.length === 0) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    if (!isPlainObject(parsed)) return null;
    const width = Number(parsed.width);
    const height = Number(parsed.height);
    const displayWidth = Number(parsed.display_width);
    const displayHeight = Number(parsed.display_height);
    if (!(width > 0) || !(height > 0) || !(displayWidth > 0) || !(displayHeight > 0)) return null;
    return { width: Math.round(width), height: Math.round(height), display_width: Math.round(displayWidth), display_height: Math.round(displayHeight) };
  } catch { return null; }
}

/* ————————————————————————— 纯函数：帧文件与统计 ————————————————————————— */

const FRAME_NAME_RE = /^frame-(\d+)\.jpeg$/;

function frameSeqOf(name) {
  const match = FRAME_NAME_RE.exec(String(name || ''));
  if (match === null) return -1;
  const seq = Number(match[1]);
  return Number.isFinite(seq) ? seq : -1;
}

/**
 * 帧目录增量消费：只取序号大于 cursor 的帧，按序号升序。
 * @param {string[]} names 目录里的文件名
 * @param {number} cursor 已消费到的最大序号
 * @returns {Array<{ seq: number, name: string }>}
 */
function listNewFrames(names, cursor) {
  if (!Array.isArray(names)) return [];
  const since = Number.isFinite(cursor) ? cursor : -1;
  const picked = [];
  for (const name of names) {
    const seq = frameSeqOf(name);
    if (seq < 0 || seq <= since) continue;
    picked.push({ seq, name });
  }
  picked.sort((left, right) => left.seq - right.seq);
  return picked;
}

/** 已消费帧的绝对路径（调用方删除；失败不抛出）。 */
function consumedFramePaths(dir, frames) {
  if (typeof dir !== 'string' || dir.length === 0 || !Array.isArray(frames)) return [];
  const paths = [];
  for (const frame of frames) {
    if (frame && typeof frame.name === 'string' && frame.name.length > 0) {
      paths.push(path.join(dir, frame.name));
    }
  }
  return paths;
}

function mediaTypeOfPath(filePath) {
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function percentile(values, ratio) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const sorted = values.filter((value) => Number.isFinite(value)).sort((left, right) => left - right);
  if (sorted.length === 0) return 0;
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0.5));
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(clamped * sorted.length) - 1));
  return Math.round(sorted[index]);
}

/* ————————————————————————— 纯函数：变化门控（US2 / T021） ————————————————————————— */

const DIGEST_SIDECAR_SUFFIX = '.digest';

/**
 * 帧文件对应的摘要 sidecar 路径（frame-0000.jpeg → frame-0000.digest）。
 * ArkTS 录制侧写同名 sidecar；宿主按此规则读取。
 */
function digestSidecarPath(framePath) {
  const value = String(framePath === undefined || framePath === null ? '' : framePath);
  if (value.length === 0) return '';
  const lower = value.toLowerCase();
  if (lower.endsWith('.jpeg')) return value.slice(0, value.length - 5) + DIGEST_SIDECAR_SUFFIX;
  if (lower.endsWith('.jpg')) return value.slice(0, value.length - 4) + DIGEST_SIDECAR_SUFFIX;
  const dot = value.lastIndexOf('.');
  const slash = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'));
  if (dot > slash) return value.slice(0, dot) + DIGEST_SIDECAR_SUFFIX;
  return value + DIGEST_SIDECAR_SUFFIX;
}

/**
 * 字节摘要（无图像解码时的回退）：文件大小 + 均匀采样字节的 sha1。
 * 只在 sidecar 缺失时使用；无法忽略时钟/光标噪声，因此仅作兜底。
 */
function byteSampleDigest(buffer, sampleCount) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const size = buf.length;
  if (size === 0) return '0:';
  const target = Math.max(8, Math.round(positiveNumber(sampleCount, 256)));
  const step = Math.max(1, Math.floor(size / target));
  const picked = [];
  for (let index = 0; index < size && picked.length < target; index += step) picked.push(buf[index]);
  const hash = crypto.createHash('sha1').update(Buffer.from(picked)).digest('hex');
  return `${size}:${hash}`;
}

/**
 * 优先读取 sidecar digest；缺失时回退字节摘要。
 * @param {{ sidecarDigest?: string, buffer?: Buffer, bytes?: number }} input
 * @returns {{ digest: string, source: string }}
 */
function resolveFrameDigest(input) {
  const opts = input || {};
  const sidecar = typeof opts.sidecarDigest === 'string' ? opts.sidecarDigest.trim() : '';
  if (sidecar.length > 0) return { digest: sidecar, source: 'sidecar' };
  const buffer = Buffer.isBuffer(opts.buffer) ? opts.buffer : Buffer.from(opts.buffer || []);
  return { digest: byteSampleDigest(buffer), source: 'bytes' };
}

/**
 * 变化判定：首个帧必须派发；与上一帧摘要相同视为无变化（不消耗预算）。
 * @returns {{ changed: boolean, reason: string }}
 */
function frameChangeDecision(previousDigest, nextDigest) {
  const prev = typeof previousDigest === 'string' ? previousDigest.trim() : '';
  const next = typeof nextDigest === 'string' ? nextDigest.trim() : '';
  if (prev.length === 0) return { changed: true, reason: 'first_frame' };
  if (next.length === 0) return { changed: false, reason: 'no_digest' };
  if (prev === next) return { changed: false, reason: 'unchanged' };
  return { changed: true, reason: 'changed' };
}

/**
 * 派发门（T028）：把“暂停 / 预算耗尽 / 80% 降级限速”合成一个纯判定，
 * 宿主帧泵只看这个返回值决定是否派发新帧、以及最小间隔。
 * @param {{ paused?: boolean, budget?: object, fps?: number, lastDispatchAt?: number, now?: number }} input
 * @returns {{ allowed: boolean, reason: string, fps: number, minIntervalMs: number }}
 */
function frameDispatchGate(input) {
  const opts = input || {};
  const fps = clampFps(opts.fps);
  const now = typeof opts.now === 'number' ? opts.now : 0;
  const last = typeof opts.lastDispatchAt === 'number' ? opts.lastDispatchAt : 0;
  if (opts.paused === true) {
    return { allowed: false, reason: 'paused', fps: 0, minIntervalMs: 0 };
  }
  const effFps = effectiveFps(fps, opts.budget);
  if (effFps === 0) {
    return { allowed: false, reason: 'budget_paused', fps: 0, minIntervalMs: 0 };
  }
  const minIntervalMs = effFps < fps ? DEGRADED_MIN_INTERVAL_MS : 0;
  if (minIntervalMs > 0 && last > 0 && now - last < minIntervalMs) {
    return { allowed: false, reason: 'degraded_throttle', fps: effFps, minIntervalMs };
  }
  return { allowed: true, reason: '', fps: effFps, minIntervalMs };
}

/* ————————————————————————— 纯函数：敏感类别护栏（US4 / T029） ————————————————————————— */

/** 复用电脑控制模块的默认设置（含 policy.sensitiveCategories）；不可用时回退一份最小映射。 */
const SENSITIVE_FALLBACK_SETTINGS = Object.freeze({
  policy: Object.freeze({
    sensitiveCategories: Object.freeze({
      banking: Object.freeze(['com.icbc.*', 'com.ccb.*', 'com.abchina.*', 'com.bankcomm.*',
        'com.cmbchina.*', 'com.spdb.*', 'com.citicbank.*', 'com.psbc.*']),
      payment: Object.freeze(['com.huawei.wallet', 'com.unionpay.*', 'com.alipay.*', 'com.tencent.mobileqq.wallet']),
      password_manager: Object.freeze(['com.huawei.password*', 'com.bitwarden.*', 'com.onepassword.*', 'com.agilebits.*']),
    }),
  }),
});

/** 默认敏感设置：优先取电脑控制模块 normalizeSettings({})，保持唯一事实来源。 */
function defaultSensitiveSettings() {
  if (controlHelpers && typeof controlHelpers.normalizeSettings === 'function') {
    try { return controlHelpers.normalizeSettings({}); } catch { /* 回退 */ }
  }
  return SENSITIVE_FALLBACK_SETTINGS;
}

/**
 * 命中敏感类别时返回类别名（banking/payment/password_manager），否则空字符串。
 * 直接调用电脑控制模块导出的 `sensitiveCategoryOf`；不在此维护第二套规则。
 */
function liveSensitiveCategoryOf(bundleId, settings) {
  const resolved = isPlainObject(settings) ? settings : defaultSensitiveSettings();
  if (controlHelpers && typeof controlHelpers.sensitiveCategoryOf === 'function') {
    try { return String(controlHelpers.sensitiveCategoryOf(bundleId, resolved) || ''); } catch { return ''; }
  }
  /* 仅当电脑控制模块不可用（极端异常）时走本地最小匹配，规则与默认类别一致。 */
  const value = typeof bundleId === 'string' ? bundleId : '';
  if (value.length === 0) return '';
  const categories = resolved && resolved.policy && resolved.policy.sensitiveCategories;
  if (!isPlainObject(categories)) return '';
  for (const name of Object.keys(categories)) {
    const patterns = categories[name];
    if (!Array.isArray(patterns)) continue;
    for (const pattern of patterns) {
      if (typeof pattern !== 'string' || pattern.length === 0) continue;
      if (pattern.endsWith('*') ? value.startsWith(pattern.slice(0, -1)) : value === pattern) return name;
    }
  }
  return '';
}

/** 敏感护栏来源：'computer-control'（复用导出）或 'fallback'。 */
function sensitiveCategorySource() {
  return controlHelpers && typeof controlHelpers.sensitiveCategoryOf === 'function' ? 'computer-control' : 'fallback';
}

/**
 * 从 CUA 工具参数里取“已知应用”的 bundleId（纯函数）。
 * 只认显式的 app_ref/appRef/app 结构，不做任何猜测；取不到返回空字符串。
 */
function cuaAppRefBundle(args) {
  if (!isPlainObject(args)) return '';
  const refs = [args.app_ref, args.appRef, args.app, args.target_app];
  for (const ref of refs) {
    if (typeof ref === 'string' && ref.trim().length > 0) return ref.trim();
    if (isPlainObject(ref)) {
      const bundle = typeof ref.bundle_id === 'string' ? ref.bundle_id
        : (typeof ref.bundleId === 'string' ? ref.bundleId : '');
      if (bundle.trim().length > 0) return bundle.trim();
    }
  }
  const direct = typeof args.bundle_id === 'string' ? args.bundle_id
    : (typeof args.bundleId === 'string' ? args.bundleId : '');
  return direct.trim();
}

/* ————————————————————————— Lane：单帧流式推理（US1 / T013） ————————————————————————— */

/**
 * 单 lane 的 caption 推理：读帧 → base64 → `llm.stream` → 聚合 text-delta。
 * 首 token 到达时回调 `onFirstToken(ms)`（抢占判定用）；reasoning-delta 丢弃；
 * finish 的 error/aborted 分别映射。帧可直接传 `data`(base64) 或 `path` 由本函数读取。
 */
async function runCaptionLane(options) {
  const opts = options || {};
  const llm = opts.llm;
  const model = opts.model;
  const frame = opts.frame;
  const signal = opts.signal;
  const onFirstToken = typeof opts.onFirstToken === 'function' ? opts.onFirstToken : null;
  /** 流式增量回调（answer lane 用）：每次 text-delta 后带累计文本调用。 */
  const onDelta = typeof opts.onDelta === 'function' ? opts.onDelta : null;
  if (!llm || typeof llm.stream !== 'function') throw liveError('not_ready', '模型服务尚未就绪');
  if (!model || typeof model.provider !== 'string' || typeof model.model !== 'string') {
    throw liveError('not_ready', '尚未解析出可用模型');
  }
  if (!frame || (typeof frame.path !== 'string' && typeof frame.data !== 'string')) {
    throw liveError('no_frame', '没有可用的屏幕帧');
  }
  let bytes = 0;
  let data = typeof frame.data === 'string' ? frame.data : '';
  if (data.length === 0) {
    try { bytes = fs.statSync(frame.path).size; } catch { throw liveError('no_frame', '截图文件不可读'); }
    if (bytes <= 0) throw liveError('no_frame', '截图文件为空');
    if (bytes > MAX_PROBE_IMAGE_BYTES) throw liveError('no_frame', '截图过大');
    try { data = fs.readFileSync(frame.path).toString('base64'); } catch { throw liveError('no_frame', '读取截图失败'); }
  } else if (Number.isFinite(frame.bytes)) {
    bytes = frame.bytes;
  } else {
    bytes = Math.floor((data.length * 3) / 4);
  }
  const mediaType = typeof frame.mediaType === 'string' && frame.mediaType.length > 0
    ? frame.mediaType
    : (typeof frame.path === 'string' ? mediaTypeOfPath(frame.path) : 'image/jpeg');
  const tailText = typeof opts.tailText === 'string' && opts.tailText.trim().length > 0
    ? opts.tailText.trim()
    : '请用 1 句话（不超过 40 字）说明当前画面发生了什么、处于什么状态；若与上一条观察一致，只说“界面无变化”。';
  const built = buildLaneMessages({
    observations: opts.observations,
    frames: [{ mediaType, data, attachment: frame.attachment }],
    tailText,
  });
  const maxTokens = Math.round(positiveNumber(opts.maxTokens, CAPTION_MAX_TOKENS));
  const request = {
    provider: model.provider,
    model: model.model,
    system: built.system,
    messages: built.messages,
    temperature: 0,
    maxTokens,
  };
  if (signal) request.signal = signal;
  if (typeof model.reasoningEffort === 'string' && model.reasoningEffort.length > 0) {
    request.reasoningEffort = model.reasoningEffort;
  }
  const startedAt = nowMs();
  let firstTokenAt = 0;
  let textOut = '';
  let finishKind = '';
  let finishReason = '';
  let usage = null;
  let announced = false;
  for await (const chunk of llm.stream(request)) {
    if (!isPlainObject(chunk)) continue;
    const type = typeof chunk.type === 'string' ? chunk.type : 'unknown';
    if (type === 'text-delta') {
      const piece = typeof chunk.text === 'string' ? chunk.text : '';
      if (piece.length > 0) {
        if (firstTokenAt === 0) {
          firstTokenAt = nowMs();
          if (!announced && onFirstToken !== null) { announced = true; onFirstToken(firstTokenAt - startedAt); }
        }
        textOut += piece;
        if (onDelta !== null) {
          try { onDelta(textOut); } catch { /* 增量回调异常不影响聚合 */ }
        }
      }
      continue;
    }
    if (type === 'reasoning-delta') continue;
    if (type === 'usage') {
      if (isPlainObject(chunk.usage)) usage = chunk.usage;
      continue;
    }
    if (type === 'finish') {
      const reason = isPlainObject(chunk.reason) ? chunk.reason : {};
      finishKind = typeof reason.kind === 'string' ? reason.kind : 'completed';
      const failure = isPlainObject(reason.failure) ? reason.failure : null;
      finishReason = failure && typeof failure.code === 'string' ? failure.code
        : (typeof reason.code === 'string' ? reason.code : finishKind);
      if (isPlainObject(chunk.usage)) usage = chunk.usage;
      else if (isPlainObject(reason.usage)) usage = reason.usage;
    }
  }
  return {
    ok: finishKind !== 'error' && finishKind !== 'aborted',
    text: textOut.trim(),
    firstTokenMs: firstTokenAt === 0 ? 0 : firstTokenAt - startedAt,
    totalMs: nowMs() - startedAt,
    finishKind,
    finishReason,
    usage,
    usageTotalTokens: usageTotalTokens(usage),
    aborted: finishKind === 'aborted' || (signal ? signal.aborted === true : false),
    bytes,
  };
}

/* ————————————————————————— Lane Pool：8 路并发 + 有界队列 + 抢占（US1 / T012） ————————————————————————— */

/**
 * 固定 8 路并发：空闲 lane 立即处理；满载时优先 abort“尚未出首 token 的最旧 lane”，
 * 否则进入有界队列（最多保留 2 帧，满时丢最旧）。队列按最新帧优先（frameId 降序）取用。
 * 每 lane 有 deadlineMs 超时 abort。
 */
function createLanePool(options) {
  const opts = options || {};
  const concurrency = Math.round(positiveNumber(opts.concurrency, LANE_COUNT));
  const maxQueue = Math.max(1, Math.round(positiveNumber(opts.maxQueue, LANE_MAX_QUEUE)));
  const deadlineMs = Math.round(positiveNumber(opts.deadlineMs, LANE_DEADLINE_MS));
  const runner = typeof opts.runner === 'function' ? opts.runner : null;
  const getObservations = typeof opts.getObservations === 'function' ? opts.getObservations : () => [];
  const onCandidate = typeof opts.onCandidate === 'function' ? opts.onCandidate : () => false;
  const onFirstToken = typeof opts.onFirstToken === 'function' ? opts.onFirstToken : () => {};
  const onRequest = typeof opts.onRequest === 'function' ? opts.onRequest : () => {};
  const onError = typeof opts.onError === 'function' ? opts.onError : () => {};
  const onMetrics = typeof opts.onMetrics === 'function' ? opts.onMetrics : () => {};
  /** 每帧结束（成功/失败/中止）都回调一次，供宿主按 finish usage 校正预算。 */
  const onSettle = typeof opts.onSettle === 'function' ? opts.onSettle : null;
  /** 排队帧被丢弃（队列溢出/stop/closed）时回调，供宿主退还尚未发出的预扣。 */
  const onDiscard = typeof opts.onDiscard === 'function' ? opts.onDiscard : null;
  const clock = typeof opts.now === 'function' ? opts.now : nowMs;
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};

  const lanes = [];
  for (let id = 0; id < concurrency; id += 1) {
    lanes.push({ id, state: 'idle', frameId: 0, controller: null, firstTokenAt: 0, startedAt: 0, abortReason: '' });
  }
  const queue = [];
  const metrics = { inflight: 0, queued: 0, dropped: 0, requests: 0, errors: 0, accepted: 0 };
  let closed = false;

  function refresh() {
    metrics.inflight = lanes.reduce((sum, lane) => sum + (lane.state === 'inflight' ? 1 : 0), 0);
    metrics.queued = queue.length;
    onMetrics({ inflight: metrics.inflight, queued: metrics.queued, dropped: metrics.dropped });
  }

  function freeLane() {
    for (const lane of lanes) { if (lane.state === 'idle') return lane; }
    return null;
  }

  function oldestNoFirstTokenLane() {
    let victim = null;
    for (const lane of lanes) {
      if (lane.state !== 'inflight' || lane.firstTokenAt !== 0) continue;
      if (victim === null || lane.startedAt < victim.startedAt) victim = lane;
    }
    return victim;
  }

  function abortLane(lane, reason) {
    if (!lane || lane.state !== 'inflight') return;
    lane.abortReason = reason;
    if (lane.controller !== null) {
      try { lane.controller.abort(); } catch { /* ignore */ }
    }
  }

  async function runLane(lane, frame) {
    lane.state = 'inflight';
    lane.frameId = frame.id;
    lane.firstTokenAt = 0;
    lane.abortReason = '';
    lane.startedAt = clock();
    lane.controller = new AbortController();
    const controller = lane.controller;
    const signal = controller.signal;
    const timer = setTimeout(() => { try { controller.abort(); } catch { /* ignore */ } }, deadlineMs);
    if (typeof timer.unref === 'function') timer.unref();
    metrics.requests += 1;
    onRequest();
    refresh();
    const laneCtx = {
      signal,
      observations: getObservations(),
      onFirstToken: (ms) => {
        if (lane.firstTokenAt === 0) {
          lane.firstTokenAt = clock();
          onFirstToken(ms);
        }
      },
    };
    let result = null;
    let failure = null;
    try {
      if (runner === null) throw liveError('not_ready', 'lane runner 未注入');
      result = await runner(frame, laneCtx);
      if (result && result.ok === true && typeof result.text === 'string' && result.text.length > 0) {
        const committed = onCandidate({ frameId: frame.id, text: result.text, firstTokenMs: result.firstTokenMs, usage: result.usage });
        if (committed === true) metrics.accepted += 1;
      } else if (result && result.aborted !== true) {
        metrics.errors += 1;
        onError();
        diag(`实时视觉：lane ${lane.id} 帧 ${frame.id} 无有效结果 kind=${truncate(String(result.finishKind || ''), 20)} reason=${truncate(String(result.finishReason || ''), 60)}`);
      }
    } catch (error) {
      failure = error;
      metrics.errors += 1;
      onError();
      const abortedBySignal = signal.aborted === true;
      if (!(abortedBySignal && lane.abortReason === 'preempt')) {
        diag(`实时视觉：lane ${lane.id} 处理帧 ${frame.id} 失败：${truncate(String(error && error.message ? error.message : error), 160)}`);
      }
    } finally {
      clearTimeout(timer);
      if (onSettle !== null) {
        try { onSettle(frame, result, failure); } catch (settleError) {
          diag(`实时视觉：lane ${lane.id} 预算结算失败：${truncate(String(settleError && settleError.message ? settleError.message : settleError), 120)}`);
        }
      }
      lane.state = 'idle';
      lane.frameId = 0;
      lane.controller = null;
      lane.firstTokenAt = 0;
      lane.abortReason = '';
      refresh();
      pumpQueue();
    }
  }

  function pumpQueue() {
    if (closed) return;
    while (queue.length > 0) {
      const lane = freeLane();
      if (lane === null) break;
      queue.sort((left, right) => right.id - left.id); // 最新帧优先
      const frame = queue.shift();
      void runLane(lane, frame);
    }
    refresh();
  }

  function discardFrame(frame, reason) {
    if (frame === null || frame === undefined || onDiscard === null) return;
    try { onDiscard(frame, reason || 'discard'); } catch { /* 丢弃回调异常不影响队列 */ }
  }

  function dispatch(frame) {
    if (closed || !frame || !Number.isFinite(frame.id)) {
      discardFrame(frame, 'closed');
      return { scheduled: false, reason: 'closed' };
    }
    const lane = freeLane();
    if (lane !== null) {
      void runLane(lane, frame);
      return { scheduled: true, lane: lane.id };
    }
    /* 满载：优先 abort 尚未出首 token 的最旧 lane，给最新帧让路。 */
    const victim = oldestNoFirstTokenLane();
    if (victim !== null) {
      abortLane(victim, 'preempt');
      metrics.dropped += 1;
    }
    queue.push(frame);
    if (queue.length > maxQueue) {
      const dropped = queue.shift(); // 丢最旧
      metrics.dropped += 1;
      discardFrame(dropped, 'queue_overflow');
    }
    refresh();
    return { scheduled: true, queued: true, lane: -1 };
  }

  function stop() {
    closed = true;
    for (const lane of lanes) abortLane(lane, 'stop');
    const pending = queue.splice(0, queue.length);
    for (const frame of pending) discardFrame(frame, 'stop');
    refresh();
  }

  return {
    dispatch,
    stop,
    pumpQueue,
    metrics: () => ({ ...metrics }),
    snapshot: () => ({
      metrics: { ...metrics },
      lanes: lanes.map((lane) => ({ id: lane.id, state: lane.state, frameId: lane.frameId })),
      queue: queue.map((frame) => frame.id),
    }),
  };
}

/* ————————————————————————— latest-wins 聚合器（US1 / T014） ————————————————————————— */

/** 只有 frameId 严格大于已提交帧时才允许提交。 */
function shouldCommitCaption(committedFrameId, frameId) {
  const committed = Number.isFinite(committedFrameId) ? committedFrameId : 0;
  const next = Number.isFinite(frameId) ? frameId : 0;
  return next > committed;
}

/**
 * 单写者聚合器：commit 只接受 frameId > committedFrameId 的 caption，
 * 提交时 seq 自增并回调 onCommit。旧 lane 结果无法覆盖已提交的新帧。
 */
function createLatestWinsAggregator(options) {
  const opts = options || {};
  const onCommit = typeof opts.onCommit === 'function' ? opts.onCommit : () => {};
  let committedFrameId = 0;
  let seq = 0;
  function commit(candidate) {
    if (!isPlainObject(candidate)) return null;
    const frameId = Number.isFinite(candidate.frameId) ? Math.round(candidate.frameId) : 0;
    const text = typeof candidate.text === 'string' ? candidate.text.trim() : '';
    if (frameId <= 0 || text.length === 0) return null;
    if (!shouldCommitCaption(committedFrameId, frameId)) return null;
    committedFrameId = frameId;
    seq += 1;
    const committed = { frameId, text, seq };
    onCommit(committed);
    return committed;
  }
  function reset() { committedFrameId = 0; seq = 0; }
  return { commit, reset, snapshot: () => ({ committedFrameId, seq }) };
}


/* ————————————————————————— 内存状态 ————————————————————————— */

function createLiveState() {
  const now = nowMs();
  return {
    active: false,
    phase: 'idle',
    startedAt: 0,
    fps: DEFAULT_FPS,
    laneCount: LANE_COUNT,
    model: null,
    committedFrameId: 0,
    visionText: '',
    visionSeq: 0,
    answerText: '',
    answerSeq: 0,
    answerDone: false,
    error: '',
    errorCode: '',
    speechEnabled: false,
    /** 暂停（预算 100% / 敏感界面 / 用户手动）：暂停期间不派发任何新帧、不提交过期结果。 */
    paused: false,
    pauseReason: '',
    notice: '',
    /** 预算账本引用（registerLiveVision 里挂上；对快照暴露走 budgetSnapshot）。 */
    budget: null,
    updatedAt: now,
    metrics: {
      inflight: 0,
      queued: 0,
      dropped: 0,
      accepted: 0,
      ingested: 0,
      skipped: 0,
      suppressed: 0,
      requests: 0,
      errors: 0,
      answers: 0,
      answerPreempts: 0,
      budgetDegrades: 0,
      budgetPauses: 0,
      sensitivePauses: 0,
      resumptions: 0,
      firstTokenMsP50: 0,
      firstTokenMsP95: 0,
    },
    /** 诊断计数器（T032）：只累计次数/错误码，不含任何原文或图片。 */
    diag: {
      started: 0,
      stopped: 0,
      asks: 0,
      answerDeltas: 0,
      answerCommits: 0,
      answerPreempts: 0,
      answerErrors: 0,
      answerStops: 0,
      budgetDegrades: 0,
      budgetPauses: 0,
      sensitivePauses: 0,
      resumes: 0,
      framesSuppressed: 0,
      framesThrottled: 0,
      laneErrors: 0,
      modelErrors: 0,
    },
  };
}

/* ————————————————————————— 上下文取服务 ————————————————————————— */

function serviceOf(ctx, name) {
  if (!ctx || typeof ctx.get !== 'function') return null;
  try {
    const found = ctx.get(name, false);
    return found || null;
  } catch { return null; }
}

/** 从服务对象上安全地取一个“当前模型选择”（只读，绝不调用 selectModel）。 */
function readSelectionFrom(service) {
  if (!service || typeof service !== 'object') return null;
  const candidates = ['currentSelection', 'defaultSelection', 'getDefaultSelection'];
  for (const key of candidates) {
    if (typeof service[key] === 'function') {
      try {
        const value = service[key]();
        const normalized = normalizeSelection(value);
        if (normalized !== null) return normalized;
      } catch { /* 继续尝试下一个读法 */ }
    }
  }
  for (const key of ['modelSelection', 'defaultModel', 'model']) {
    const normalized = normalizeSelection(service[key]);
    if (normalized !== null) return normalized;
  }
  return null;
}

function normalizeSelection(value) {
  if (!isPlainObject(value)) return null;
  const provider = typeof value.provider === 'string' ? value.provider.trim() : '';
  const model = typeof value.model === 'string' ? value.model.trim() : '';
  if (provider.length === 0 || model.length === 0) return null;
  return {
    provider,
    model,
    reasoningEffort: typeof value.reasoningEffort === 'string' && value.reasoningEffort.length > 0
      ? value.reasoningEffort : '',
  };
}

/**
 * 解析用于实时视觉的 provider/model（只读）。
 * 顺序：agentDefaultModel → agents → sessionController → llm 目录里第一个支持 image 的模型。
 * 当前模型不支持图片时**不回退换模型**（spec: 不自动换模型），直接报 image_unsupported。
 * @returns {Promise<{ provider: string, model: string, supportsImage: boolean, reasoningEffort?: string, name?: string }>}
 */
async function resolveLiveModel(ctx, diag) {
  const llm = serviceOf(ctx, 'llm');
  if (!llm || typeof llm.stream !== 'function') {
    throw liveError('not_ready', '模型服务尚未就绪（ctx.get("llm") 不可用）');
  }
  let selection = null;
  for (const name of ['agentDefaultModel', 'agents', 'sessionController']) {
    const service = serviceOf(ctx, name);
    if (!service) continue;
    selection = readSelectionFrom(service);
    if (selection !== null) {
      if (typeof diag === 'function') diag(`实时视觉：当前模型来自 ${name}（${selection.provider}/${selection.model}）`);
      break;
    }
  }
  if (selection !== null) {
    return finalizeModel(llm, selection, diag);
  }
  /* 当前模型取不到：从目录挑第一个声明支持 image 的已配置模型。 */
  const catalog = await buildProviderCatalog(llm);
  const picked = selectImageModelFromCatalog(catalog);
  if (picked === null) {
    throw liveError('image_unsupported', '没有找到声明支持图片输入的已配置模型；请先在设置里配置一个多模态模型');
  }
  if (typeof diag === 'function') diag(`实时视觉：目录回退选中 ${picked.provider}/${picked.model}`);
  return finalizeModel(llm, picked, diag);
}

async function buildProviderCatalog(llm) {
  let providers = [];
  try {
    providers = typeof llm.listProviders === 'function' ? llm.listProviders() : [];
  } catch { providers = []; }
  const catalog = [];
  for (const provider of Array.isArray(providers) ? providers : []) {
    if (!isPlainObject(provider) || typeof provider.id !== 'string' || provider.id.length === 0) continue;
    let models = [];
    try {
      models = typeof llm.listModels === 'function' ? await llm.listModels(provider.id) : [];
    } catch { models = []; }
    catalog.push({ id: provider.id, models: Array.isArray(models) ? models : [] });
  }
  return catalog;
}

async function finalizeModel(llm, selection, diag) {
  let info;
  try {
    if (typeof llm.resolveModelInfo !== 'function') {
      throw liveError('not_ready', 'llm.resolveModelInfo 不可用，无法校验图片能力');
    }
    info = await llm.resolveModelInfo(selection.provider, selection.model);
  } catch (error) {
    if (error && error.code === 'not_ready') throw error;
    const detail = String(error && error.message ? error.message : error);
    if (typeof diag === 'function') diag(`实时视觉：解析模型失败 ${selection.provider}/${selection.model}：${truncate(detail, 200)}`);
    throw liveError('model_failed', `无法校验模型 ${selection.provider}/${selection.model}：${truncate(detail, 160)}`);
  }
  if (!hasImageModality(info)) {
    throw liveError('image_unsupported',
      `当前模型 ${selection.provider}/${selection.model} 不支持图片输入，实时视觉不可用（不会自动换成别的模型）`);
  }
  return {
    provider: selection.provider,
    model: selection.model,
    supportsImage: true,
    reasoningEffort: pickReasoningEffort(info) || selection.reasoningEffort || undefined,
    name: typeof info.name === 'string' ? info.name : '',
  };
}

/* ————————————————————————— CUA 录制客户端（回环工具端点） ————————————————————————— */

/**
 * 通过宿主自己的 /dshm-computer-control/tool 端点驱动 CUA 录制。
 * 端口与 token 每次从 home/host-ready.json 热读取（找不到即报 not_ready）。
 */
function createCuaRecordClient(options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  const timeoutMs = Math.round(positiveNumber(opts.timeoutMs, 4000));

  function ready() {
    if (home.length === 0) return null;
    return readHostReady(home);
  }

  function postTool(tool, args) {
    const endpoint = ready();
    if (endpoint === null) {
      return Promise.reject(liveError('not_ready', '宿主端口或 host token 不可用（host-ready.json 缺失/无效）'));
    }
    const payload = JSON.stringify({ tool, args: isPlainObject(args) ? args : {} });
    return new Promise((resolve, reject) => {
      const request = http.request({
        host: '127.0.0.1',
        port: endpoint.port,
        path: '/dshm-computer-control/tool',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          'x-dshm-token': endpoint.token,
        },
      }, (response) => {
        const chunks = [];
        let bytes = 0;
        response.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > MAX_BODY_BYTES * 8) { request.destroy(); return; }
          chunks.push(chunk);
        });
        response.on('end', () => {
          let parsed = null;
          try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { parsed = null; }
          if (!isPlainObject(parsed)) {
            reject(liveError('record_failed', `电脑控制端点返回了无法解析的响应（${tool}）`));
            return;
          }
          if (parsed.ok === true) {
            resolve(isPlainObject(parsed.data) ? parsed.data : {});
            return;
          }
          const code = typeof parsed.code === 'string' && parsed.code.length > 0 ? parsed.code : 'record_failed';
          reject(liveError('record_failed', `${tool} 失败：${truncate(parsed.message || code, 200)}（原始码 ${code}）`));
        });
      });
      request.setTimeout(timeoutMs, () => {
        request.destroy(liveError('record_failed', `${tool} 在 ${timeoutMs}ms 内未应答`));
      });
      request.on('error', (error) => {
        const code = error && error.code === 'ECONNREFUSED' ? 'not_ready' : 'record_failed';
        reject(liveError(code, `${tool} 请求失败：${truncate(String(error && error.message ? error.message : error), 160)}`));
      });
      request.end(payload);
    });
  }

  return {
    ready,
    /** 开始录制：返回 { sessionId, dir, frames, bytes, durationMs }。 */
    async start(settings) {
      const input = settings || {};
      const args = {
        fps: clampFps(input.fps),
        maxFrames: Math.round(positiveNumber(input.maxFrames, RECORD_MAX_FRAMES)),
      };
      if (input.digest === true) args.digest = true;
      const data = await postTool('computer_record_start', args);
      if (typeof data.dir !== 'string' || data.dir.length === 0) {
        throw liveError('record_failed', '录制已开始但未返回帧目录');
      }
      diag(`实时视觉：录制已开始 session=${String(data.sessionId || '')} dir=${data.dir}`);
      return data;
    },
    async stop() {
      try {
        const data = await postTool('computer_record_stop', {});
        diag(`实时视觉：录制已停止 frames=${Number(data.frames) || 0}`);
        return data;
      } catch (error) {
        diag(`实时视觉：停止录制失败：${truncate(String(error && error.message ? error.message : error), 160)}`);
        throw error;
      }
    },
    /** 取一帧截图路径（probe 无 framePath 时使用）。 */
    async screenshotPath() {
      const data = await postTool('computer_get_state', { include_screenshot: true });
      const shot = typeof data.screenshot_path === 'string' && data.screenshot_path.length > 0
        ? data.screenshot_path
        : (typeof data.path === 'string' ? data.path : '');
      if (shot.length === 0) throw liveError('no_frame', 'computer_get_state 未返回 screenshot_path');
      return shot;
    },
  };
}

/* ————————————————————————— 帧泵（增量消费 + 280 帧无缝续接） ————————————————————————— */

/**
 * 帧目录轮询：按序号增量取帧 → 交给 onFrames → 删除已消费文件；
 * 单个 session 到 RECORD_RESTART_AT 帧时 stop 后立即 start 新 session。
 */
function createFramePump(options) {
  const opts = options || {};
  const client = opts.client;
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  const onFrames = typeof opts.onFrames === 'function' ? opts.onFrames : null;
  const pollMs = Math.round(positiveNumber(opts.pollMs, RECORD_POLL_MS));
  let timer = null;
  let dir = '';
  let cursor = -1;
  let framesInSession = 0;
  let stopped = true;
  let restarting = false;

  function cleanupPaths(paths) {
    for (const filePath of paths) {
      try { fs.rmSync(filePath, { force: true }); } catch { /* 删除失败不影响采帧 */ }
    }
  }

  async function tick() {
    if (stopped || dir.length === 0) return;
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch { return; }
    const fresh = listNewFrames(names, cursor);
    if (fresh.length === 0) return;
    cursor = fresh[fresh.length - 1].seq;
    framesInSession += fresh.length;
    const paths = consumedFramePaths(dir, fresh);
    if (onFrames !== null) {
      try {
        await onFrames(fresh.map((frame) => ({ seq: frame.seq, path: path.join(dir, frame.name) })));
      } catch (error) {
        diag(`实时视觉：帧消费失败 ${truncate(String(error && error.message ? error.message : error), 160)}`);
      }
    }
    cleanupPaths(paths);
    if (framesInSession >= RECORD_RESTART_AT && !restarting) {
      restarting = true;
      try {
        await client.stop();
      } catch { /* 已经在重启路径上，失败也继续尝试新 session */ }
      try {
        const restartArgs = { fps: opts.fps };
        if (opts.digest === true) restartArgs.digest = true;
        const started = await client.start(restartArgs);
        dir = typeof started.dir === 'string' ? started.dir : '';
        cursor = -1;
        framesInSession = 0;
        diag(`实时视觉：已无缝续接录制 dir=${dir}`);
      } catch (error) {
        diag(`实时视觉：续接录制失败：${truncate(String(error && error.message ? error.message : error), 160)}`);
        dir = '';
      } finally {
        restarting = false;
      }
    }
  }

  return {
    async start(started) {
      const data = started || {};
      dir = typeof data.dir === 'string' ? data.dir : '';
      cursor = -1;
      framesInSession = Number.isFinite(Number(data.frames)) ? Number(data.frames) : 0;
      stopped = false;
      if (timer === null) {
        timer = setInterval(() => { void tick(); }, pollMs);
        if (typeof timer.unref === 'function') timer.unref();
      }
      return dir;
    },
    async stopSession() {
      const currentDir = dir;
      stopped = true;
      if (timer !== null) { clearInterval(timer); timer = null; }
      dir = '';
      cursor = -1;
      framesInSession = 0;
      /* 清理残留帧，避免临时目录长留画面。 */
      if (currentDir.length > 0) {
        try {
          const names = fs.readdirSync(currentDir);
          const remaining = listNewFrames(names, -1);
          const paths = [];
          for (const frame of remaining) {
            const framePath = path.join(currentDir, frame.name);
            paths.push(framePath);
            paths.push(digestSidecarPath(framePath));
          }
          cleanupPaths(paths);
        } catch { /* 目录已不存在 */ }
      }
      return currentDir;
    },
    snapshot() {
      return { dir, cursor, framesInSession, running: !stopped };
    },
  };
}

/* ————————————————————————— probe（一次真实流式请求） ————————————————————————— */

/**
 * 发一次真实的 llm.stream 请求：固定 system 前缀 + 一条 text + 一张 image。
 * 统计 chunk 类型、首 token 延迟、文本、finish reason、usage（若有）。
 * 错误不吞：抛给调用方映射成可展示错误码。
 */
async function runProbe(options) {
  const opts = options || {};
  const llm = opts.llm;
  const model = opts.model;
  const frame = opts.frame;
  const signal = opts.signal;
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!llm || typeof llm.stream !== 'function') throw liveError('not_ready', '模型服务尚未就绪');
  if (!model || typeof model.provider !== 'string' || typeof model.model !== 'string') {
    throw liveError('not_ready', '尚未解析出可用模型');
  }
  if (!frame || typeof frame.path !== 'string') throw liveError('no_frame', '没有可用的屏幕帧');

  let bytes = 0;
  try {
    bytes = fs.statSync(frame.path).size;
  } catch {
    throw liveError('no_frame', `截图文件不可读：${truncate(frame.path, 200)}`);
  }
  if (bytes <= 0) throw liveError('no_frame', '截图文件为空');
  if (bytes > MAX_PROBE_IMAGE_BYTES) {
    throw liveError('no_frame', `截图过大（${bytes} 字节），超过 ${MAX_PROBE_IMAGE_BYTES} 上限`);
  }
  let data = '';
  try {
    data = fs.readFileSync(frame.path).toString('base64');
  } catch (error) {
    throw liveError('no_frame', `读取截图失败：${truncate(String(error && error.message ? error.message : error), 160)}`);
  }

  const tailText = typeof opts.text === 'string' && opts.text.trim().length > 0
    ? opts.text.trim()
    : '请用 1–2 句话描述当前屏幕画面与状态。';
  let attachment = null;
  const attachments = opts.attachments;
  if (attachments && typeof attachments.saveImage === 'function') {
    try {
      attachment = await attachments.saveImage({
        data: Buffer.from(data, 'base64'),
        mediaType: mediaTypeOfPath(frame.path),
        name: path.basename(frame.path),
      });
    } catch (error) {
      throw liveError('no_frame', `保存屏幕帧附件失败：${truncate(String(error && error.message ? error.message : error), 160)}`);
    }
  }
  const built = buildLaneMessages({
    observations: [],
    frames: [{ mediaType: mediaTypeOfPath(frame.path), data, attachment }],
    tailText,
  });
  const request = {
    provider: model.provider,
    model: model.model,
    system: built.system,
    messages: built.messages,
    temperature: 0,
    maxTokens: CAPTION_MAX_TOKENS,
  };
  if (signal) request.signal = signal;
  if (typeof model.reasoningEffort === 'string' && model.reasoningEffort.length > 0) {
    request.reasoningEffort = model.reasoningEffort;
  }

  const startedAt = nowMs();
  let firstTokenAt = 0;
  let textOut = '';
  let reasoningChars = 0;
  let finishReason = '';
  let finishKind = '';
  let usage = null;
  const chunkTypes = {};
  const firstChunkType = { value: '' };

  for await (const chunk of llm.stream(request)) {
    if (!isPlainObject(chunk)) continue;
    const type = typeof chunk.type === 'string' ? chunk.type : 'unknown';
    chunkTypes[type] = (chunkTypes[type] || 0) + 1;
    if (firstChunkType.value === '') firstChunkType.value = type;
    if (type === 'text-delta') {
      const piece = typeof chunk.text === 'string' ? chunk.text : '';
      if (piece.length > 0) {
        if (firstTokenAt === 0) firstTokenAt = nowMs();
        textOut += piece;
      }
      continue;
    }
    if (type === 'reasoning-delta') {
      const piece = typeof chunk.text === 'string' ? chunk.text : '';
      reasoningChars += piece.length;
      continue;
    }
    if (type === 'usage') {
      if (isPlainObject(chunk.usage)) usage = chunk.usage;
      continue;
    }
    if (type === 'finish') {
      const reason = isPlainObject(chunk.reason) ? chunk.reason : {};
      finishKind = typeof reason.kind === 'string' ? reason.kind : 'completed';
      const failure = isPlainObject(reason.failure) ? reason.failure : null;
      finishReason = failure && typeof failure.code === 'string' ? failure.code
        : (typeof reason.code === 'string' ? reason.code : finishKind);
      if (isPlainObject(chunk.usage)) usage = chunk.usage;
      else if (isPlainObject(reason.usage)) usage = reason.usage;
    }
  }

  const finishedAt = nowMs();
  if (finishKind === 'error' || finishKind === 'aborted') {
    diag(`实时视觉：probe 结束于 ${finishKind}（${finishReason || 'unknown'}）`);
  }
  return {
    ok: finishKind !== 'error' && finishKind !== 'aborted',
    provider: model.provider,
    model: model.model,
    providerModel: `${model.provider}/${model.model}`,
    supportsImage: true,
    reasoningEffort: typeof model.reasoningEffort === 'string' ? model.reasoningEffort : '',
    framePath: frame.path,
    frameBytes: bytes,
    frameAccepted: true,
    chunkTypes,
    firstChunkType: firstChunkType.value,
    firstTokenMs: firstTokenAt === 0 ? 0 : firstTokenAt - startedAt,
    totalMs: finishedAt - startedAt,
    text: truncate(textOut.trim(), 2000),
    textChars: textOut.trim().length,
    reasoningChars,
    finishKind,
    finishReason,
    usage,
    usageTotalTokens: usageTotalTokens(usage),
  };
}

/* ————————————————————————— 注册 ————————————————————————— */

function sendJson(response, code, body) {
  const text = JSON.stringify(body);
  response.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

/** 端点错误码 → HTTP 状态（域错误用 200 + ok:false，便于悬浮条直接展示）。 */
function httpStatusFor(code) {
  if (code === 'not_ready') return 503;
  if (code === 'invalid_request' || code === 'bad_action') return 400;
  return 200;
}

/**
 * 注册实时屏幕视觉宿主服务。
 * @param ctx cordis 宿主上下文（需要 webServer；按需取 llm/agents/agentDefaultModel/sessionController）
 * @param options {{ home: string, workspace?: string, diag?: (line: string) => void }}
 * @returns {{ supported: boolean, status: () => object, dispose: () => void } | null}
 */
function registerLiveVision(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' && opts.home.length > 0 ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  const workspace = typeof opts.workspace === 'string' && opts.workspace.length > 0 ? opts.workspace : home;
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') {
    diag('实时视觉：ctx.webServer 不可用，跳过注册');
    return null;
  }
  if (home.length === 0) {
    diag('实时视觉：home 为空，跳过注册');
    return null;
  }

  const supported = liveVisionSupported(process.env);
  const state = createLiveState();
  const budget = createBudgetLedger({ now: nowMs() });
  state.budget = budget;
  let observations = []; // 单写者日志（只有聚合器/本模块 append）
  const firstTokenSamples = [];
  let pump = null;
  let recordDir = '';
  let abortProbe = null;
  /** 8 路 lane pool（仅在 start 后存在；stop/dispose 置空）。 */
  let pool = null;
  /** 变化门控：上一派发帧的摘要。 */
  let lastFrameDigest = '';
  /** 单调递增帧序号（跨录制 session 续接，不用文件 seq，避免 280 帧重启后回绕）。 */
  let frameCounter = 0;
  /** 最近派发的若干帧图片字节（id → {id,data,mediaType,bytes,width,height,display_*}），供 answer lane/动作共享。 */
  const frameImages = new Map();
  /** 录制目录 → meta.json 缓存（避免每帧重复读盘）。 */
  const frameMetaByDir = new Map();
  /** 已预扣但尚未收到 finish usage 的 caption 帧（frameId → cost），用于预算校正/退款。 */
  const pendingCharges = new Map();
  /** 最新一次“已提交 caption”对应的帧图片（answer lane 的唯一取帧来源）。 */
  let latestCommittedImage = null;
  /** 上次真正派发的时间戳（预算降级后据此限速到 1fps）。 */
  let lastDispatchAt = 0;
  /** 当前 answer lane 句柄（{ id, controller, frameId, text }）与自增序号（用于抢占）。 */
  let answerRun = null;
  let answerRunId = 0;
  const aggregator = createLatestWinsAggregator();

  const recordClient = createCuaRecordClient({ home, diag });
  const hostTokenOk = (request) => constantTimeEqual((readHostReady(home) || {}).token, requestTokenFrom(request));

  function touch() {
    state.updatedAt = nowMs();
  }

  function noteFirstToken(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return;
    firstTokenSamples.push(Math.round(ms));
    while (firstTokenSamples.length > MAX_METRIC_SAMPLES) firstTokenSamples.shift();
    state.metrics.firstTokenMsP50 = percentile(firstTokenSamples, 0.5);
    state.metrics.firstTokenMsP95 = percentile(firstTokenSamples, 0.95);
  }

  function snapshot() {
    const budgetView = budgetSnapshot(budget, nowMs());
    /* 暂停提示优先级：暂停提示 > 预算提示；都只含计数/说明，不含任何原文。 */
    const notice = state.notice.length > 0 ? state.notice : budgetView.notice;
    return {
      ok: true,
      supported,
      active: state.active,
      phase: state.phase,
      fps: state.fps,
      laneCount: state.laneCount,
      model: state.model === null ? null : { ...state.model },
      committedFrameId: state.committedFrameId,
      visionText: state.visionText,
      visionSeq: state.visionSeq,
      answerText: state.answerText,
      answerSeq: state.answerSeq,
      answerDone: state.answerDone,
      paused: state.paused,
      pauseReason: state.pauseReason,
      notice,
      error: state.error,
      errorCode: state.errorCode,
      speechEnabled: state.speechEnabled,
      metrics: { ...state.metrics },
      diag: { ...state.diag },
      budget: budgetView,
      startedAt: state.startedAt,
      updatedAt: state.updatedAt,
    };
  }

  function clearOutputs() {
    state.visionText = '';
    state.visionSeq = 0;
    state.answerText = '';
    state.answerSeq = 0;
    state.answerDone = false;
    state.committedFrameId = 0;
    state.metrics.inflight = 0;
    state.metrics.queued = 0;
  }

  /** 每次 start 重置本会话指标与采样，避免上一轮统计污染。 */
  function resetSessionMetrics() {
    state.metrics.inflight = 0;
    state.metrics.queued = 0;
    state.metrics.dropped = 0;
    state.metrics.accepted = 0;
    state.metrics.ingested = 0;
    state.metrics.skipped = 0;
    state.metrics.suppressed = 0;
    state.metrics.requests = 0;
    state.metrics.errors = 0;
    state.metrics.answers = 0;
    state.metrics.answerPreempts = 0;
    state.metrics.budgetDegrades = 0;
    state.metrics.budgetPauses = 0;
    state.metrics.sensitivePauses = 0;
    state.metrics.resumptions = 0;
    state.metrics.firstTokenMsP50 = 0;
    state.metrics.firstTokenMsP95 = 0;
    firstTokenSamples.length = 0;
    for (const key of Object.keys(state.diag)) state.diag[key] = 0;
  }

  /** caption 帧结束：按 finish usage 校正预扣；无 usage（失败/中止）保留保守预扣。 */
  function settleCaptionBudget(frame, result) {
    if (!frame || !Number.isFinite(frame.id)) return;
    const cost = pendingCharges.get(frame.id);
    if (cost === undefined) return;
    pendingCharges.delete(frame.id);
    if (result && result.usageTotalTokens > 0) {
      budgetSettle(budget, cost, result.usage, nowMs());
      if (budget.paused && !state.paused && state.active && state.phase !== 'stopping') pauseForBudget();
    }
  }

  /** 未发出的排队帧/停止时丢弃帧：退还预扣。 */
  function discardPendingCharge(frame) {
    if (!frame || !Number.isFinite(frame.id)) return;
    const cost = pendingCharges.get(frame.id);
    if (cost === undefined) return;
    pendingCharges.delete(frame.id);
    budgetRefund(budget, cost, nowMs());
    touch();
  }

  /** latest-wins 提交：只有更新的帧可以覆盖 visionText，并单写者追加观察。 */
  function handleCaption(candidate) {
    /* 停止中/暂停期间在途 lane 允许跑完，但结果不得提交，避免过期/敏感理解外显。 */
    if (!state.active || state.phase === 'stopping' || state.paused) return false;
    const committed = aggregator.commit(candidate);
    if (committed === null) return false;
    state.committedFrameId = committed.frameId;
    state.visionText = committed.text;
    state.visionSeq = committed.seq;
    observations = appendObservation(observations, {
      frameId: committed.frameId, ts: nowMs(), text: committed.text, kind: 'caption',
    }, 32);
    /* 只保留“已提交帧”的图片供提问使用；更早的帧字节立即释放。 */
    const image = frameImages.get(committed.frameId);
    if (image) latestCommittedImage = image;
    for (const key of Array.from(frameImages.keys())) {
      if (key < committed.frameId) frameImages.delete(key);
    }
    state.metrics.accepted += 1;
    touch();
    return true;
  }

  /** 记住一帧图片（仅内存，最多 FRAME_IMAGE_CACHE 帧；stop 时全部清空）。 */
  function rememberFrameImage(frame) {
    if (!frame || !Number.isFinite(frame.id) || typeof frame.data !== 'string') return;
    frameImages.set(frame.id, {
      id: frame.id,
      data: frame.data,
      mediaType: frame.mediaType || 'image/jpeg',
      bytes: frame.bytes || 0,
      attachment: frame.attachment || null,
      width: Number(frame.width) || 0,
      height: Number(frame.height) || 0,
      display_width: Number(frame.display_width) || 0,
      display_height: Number(frame.display_height) || 0,
      captured_at: Number(frame.captured_at) || 0,
    });
    const keys = Array.from(frameImages.keys()).sort((left, right) => left - right);
    while (keys.length > FRAME_IMAGE_CACHE) {
      frameImages.delete(keys.shift());
    }
  }

  function clearFrameImages() {
    frameImages.clear();
    frameMetaByDir.clear();
    latestCommittedImage = null;
    lastDispatchAt = 0;
  }

  /**
   * 帧泵回调：逐帧变化门控 → 派发门（暂停/降级/预算） → 预算预扣 → 派发到 lane pool。
   * 帧字节一次读出（base64 交给 lane），因此帧泵随后删除临时文件不会影响推理。
   * 暂停期间只清理 sidecar、不再新增任何模型请求（T028/T029）。
   */
  async function processFrames(frames) {
    for (const frame of frames) {
      state.metrics.ingested += 1;
      const sidecarPath = digestSidecarPath(frame.path);
      if (state.paused) {
        /* 暂停：不读帧字节、不派发、不预扣；只把 sidecar 清掉，帧文件由帧泵删除。 */
        if (sidecarPath.length > 0) { try { fs.rmSync(sidecarPath, { force: true }); } catch { /* ignore */ } }
        state.metrics.suppressed += 1;
        state.diag.framesSuppressed += 1;
        continue;
      }
      let buffer;
      try { buffer = fs.readFileSync(frame.path); } catch { continue; }
      let sidecarDigest = '';
      if (sidecarPath.length > 0) {
        try { sidecarDigest = fs.readFileSync(sidecarPath, 'utf8').trim(); } catch { sidecarDigest = ''; }
        if (sidecarDigest.length === 0) {
          /* 录制侧写 JPEG 后才落 digest，轮询恰好撞上短暂竞态：等 25ms 再读一次。 */
          await new Promise((resolveWait) => setTimeout(resolveWait, 25));
          try { sidecarDigest = fs.readFileSync(sidecarPath, 'utf8').trim(); } catch { sidecarDigest = ''; }
        }
        try { fs.rmSync(sidecarPath, { force: true }); } catch { /* ignore */ }
      }
      const resolved = resolveFrameDigest({ sidecarDigest, buffer });
      const decision = frameChangeDecision(lastFrameDigest, resolved.digest);
      if (!decision.changed) {
        state.metrics.skipped += 1;
        touch();
        continue;
      }
      /* 派发门：暂停 / 预算 100% / 80% 降级限速都在这里统一判定。 */
      const gate = frameDispatchGate({
        paused: state.paused,
        budget,
        fps: state.fps,
        lastDispatchAt,
        now: nowMs(),
      });
      if (!gate.allowed) {
        if (gate.reason === 'budget_paused') pauseForBudget();
        else if (gate.reason === 'degraded_throttle') { state.diag.framesThrottled += 1; state.metrics.skipped += 1; }
        else { state.metrics.suppressed += 1; state.diag.framesSuppressed += 1; }
        touch();
        continue;
      }
      if (pool === null) {
        state.metrics.suppressed += 1;
        state.diag.framesSuppressed += 1;
        touch();
        continue;
      }
      lastFrameDigest = resolved.digest;
      const frameId = ++frameCounter;
      const estimate = estimateRequestTokens({ text: '', imageBytes: buffer.length, maxTokens: CAPTION_MAX_TOKENS });
      const charge = budgetPrecharge(budget, estimate.totalTokens, nowMs());
      if (!charge.allowed) {
        pauseForBudget();
        state.metrics.suppressed += 1;
        state.diag.framesSuppressed += 1;
        touch();
        continue;
      }
      if (charge.degraded && state.metrics.budgetDegrades === 0) {
        state.metrics.budgetDegrades += 1;
        state.diag.budgetDegrades += 1;
      }
      if (budget.degraded && !state.paused) state.phase = 'degraded';
      lastDispatchAt = nowMs();
      const mediaType = mediaTypeOfPath(frame.path);
      const frameBase64 = buffer.toString('base64');
      pendingCharges.set(frameId, charge.cost);
      let attachment = null;
      const attachmentsService = serviceOf(ctx, 'attachments');
      if (attachmentsService && typeof attachmentsService.saveImage === 'function') {
        try {
          attachment = await attachmentsService.saveImage({
            data: buffer,
            mediaType,
            name: path.basename(frame.path),
          });
        } catch (error) {
          discardPendingCharge({ id: frameId });
          state.metrics.errors += 1;
          state.errorCode = 'model_failed';
          state.error = truncate(`实时视觉：保存帧附件失败：${String(error && error.message ? error.message : error)}`, 200);
          touch();
          continue;
        }
      }
      const frameDir = path.dirname(frame.path);
      let frameMeta = frameMetaByDir.get(frameDir);
      if (frameMeta === undefined) {
        frameMeta = readRecordingMeta(frameDir);
        if (frameMeta !== null) frameMetaByDir.set(frameDir, frameMeta);
      }
      let capturedAt = 0;
      try { capturedAt = Math.round(fs.statSync(frame.path).mtimeMs); } catch { capturedAt = 0; }
      const frameDims = frameMeta || { width: 0, height: 0, display_width: 0, display_height: 0 };
      const dispatched = pool.dispatch({
        id: frameId,
        path: frame.path,
        bytes: buffer.length,
        mediaType,
        data: frameBase64,
        attachment,
        width: frameDims.width,
        height: frameDims.height,
        display_width: frameDims.display_width,
        display_height: frameDims.display_height,
        captured_at: capturedAt,
      });
      if (dispatched.scheduled === false) {
        discardPendingCharge({ id: frameId });
      } else {
        rememberFrameImage({
          id: frameId, data: frameBase64, mediaType, bytes: buffer.length, attachment,
          width: frameDims.width, height: frameDims.height,
          display_width: frameDims.display_width, display_height: frameDims.display_height,
          captured_at: capturedAt,
        });
      }
      /* 这一帧刚好把预算顶到 100%：允许它在途跑完，但从此不再派发新帧。 */
      if (charge.paused) pauseForBudget();
    }
    touch();
  }

  /** 创建 8 路 lane pool，把 runner/预算/聚合/metrics 全部接上。 */
  function buildLanePool(model) {
    const llm = serviceOf(ctx, 'llm');
    if (!llm || typeof llm.stream !== 'function') throw liveError('not_ready', '模型服务尚未就绪');
    return createLanePool({
      concurrency: LANE_COUNT,
      maxQueue: LANE_MAX_QUEUE,
      deadlineMs: LANE_DEADLINE_MS,
      runner: (frame, laneCtx) => runCaptionLane({
        llm,
        model,
        frame,
        signal: laneCtx.signal,
        observations: laneCtx.observations,
        onFirstToken: laneCtx.onFirstToken,
        maxTokens: CAPTION_MAX_TOKENS,
        diag,
      }),
      getObservations: () => observationSnapshot(observations, OBSERVATION_WINDOW),
      onFirstToken: (ms) => noteFirstToken(ms),
      onCandidate: (candidate) => handleCaption(candidate),
      onRequest: () => { state.metrics.requests += 1; touch(); },
      onError: () => { state.metrics.errors += 1; state.diag.laneErrors += 1; touch(); },
      onSettle: (frame, result) => settleCaptionBudget(frame, result),
      onDiscard: (frame) => discardPendingCharge(frame),
      onMetrics: (m) => {
        state.metrics.inflight = m.inflight;
        state.metrics.queued = m.queued;
        state.metrics.dropped = m.dropped;
      },
      diag,
    });
  }

  /* ———————————————— 暂停 / 恢复（US4 / T028-T029） ———————————————— */

  /**
   * 进入暂停：不再派发新帧、不提交过期结果。
   * reason: 'budget' | 'sensitive' | 'manual'
   * abortInflight=true 时立即 abort 全部在途 lane（敏感场景，避免已发出的敏感帧继续产出/提交）。
   */
  function markPaused(reason, notice, abortInflight) {
    const firstTime = !state.paused;
    state.paused = true;
    state.pauseReason = reason;
    state.notice = typeof notice === 'string' && notice.length > 0 ? notice : '实时视觉已暂停';
    state.phase = 'degraded';
    if (reason === 'budget') { state.metrics.budgetPauses += 1; state.diag.budgetPauses += 1; }
    if (reason === 'sensitive') { state.metrics.sensitivePauses += 1; state.diag.sensitivePauses += 1; }
    if (abortInflight === true && pool !== null) {
      try { pool.stop(); } catch { /* ignore */ }
      pool = null;
      lastFrameDigest = '';
    }
    abortAnswer('pause');
    touch();
    if (firstTime) diag(`实时视觉 diag：已暂停 reason=${reason} 抑制帧=${state.metrics.suppressed} 请求=${state.metrics.requests}`);
    return snapshot();
  }

  /** 预算 100%：暂停但不 abort 在途 lane（允许跑完、结果按 handleCaption 的 paused 判定不提交）。 */
  function pauseForBudget() {
    if (state.paused && state.pauseReason === 'budget') return;
    markPaused('budget', budget.notice || '实时视觉已暂停：token 预算已用尽', false);
  }

  /** 清掉暂停标志并恢复派发；预算暂停必须先提高上限（budget.paused 仍为真则拒绝）。 */
  function resumeInternal(origin) {
    if (!state.active) return snapshot();
    if (state.paused && state.pauseReason === 'budget') {
      rollBudgetWindow(budget, nowMs());
      refreshBudgetFlags(budget);
      if (budget.paused) {
        throw liveError('budget_paused', 'token 预算仍未恢复：请先在控制端点提高 minuteLimit/sessionLimit，再 resume');
      }
    }
    if (!state.paused) return snapshot();
    const wasSensitive = state.pauseReason === 'sensitive';
    state.paused = false;
    state.pauseReason = '';
    state.notice = budget.degraded ? budget.notice : '';
    state.phase = budget.degraded ? 'degraded' : 'running';
    state.metrics.resumptions += 1;
    state.diag.resumes += 1;
    lastFrameDigest = '';
    lastDispatchAt = 0;
    /* 敏感暂停时 pool 已被 stop；这里按当前模型重建，恢复后继续最新帧优先。 */
    if (pool === null && state.model !== null) {
      try { pool = buildLanePool(state.model); } catch { pool = null; }
    }
    touch();
    diag(`实时视觉 diag：已恢复 origin=${origin || 'control'} 敏感暂停=${wasSensitive ? 1 : 0}`);
    return snapshot();
  }

  /**
   * CUA 工具调用钩子（T029）：当调用带有已知 app_ref/bundle 且命中敏感类别时暂停。
   * 说明：HarmonyOS 公开 API 无法可靠获取“当前前台应用”，所以只在 CUA 显式带上
   * app_ref/launch 目标时判定；不会伪造“已检测前台敏感应用”。真正的 CUA → live 接线
   * 需改 dshm-computer-control.cjs（本轮范围外），见 p0-probe.md。
   */
  function noteCuaToolCall(tool, args) {
    const bundle = cuaAppRefBundle(args);
    if (bundle.length === 0) return { paused: state.paused, category: '', bundle: '' };
    const category = liveSensitiveCategoryOf(bundle, defaultSensitiveSettings());
    if (category.length === 0) return { paused: state.paused, category: '', bundle };
    markPaused('sensitive',
      `实时视觉已暂停：CUA 目标 ${bundle} 属于高风险类别「${category}」，需用户显式 resume`, true);
    diag(`实时视觉 diag：敏感暂停 category=${category} tool=${truncate(String(tool || ''), 40)}`);
    return { paused: true, category, bundle };
  }

  /* ———————————————— answer lane（US3 / T024） ———————————————— */

  /** abort 当前 answer lane（新问题抢占 / 停止 / 暂停 / 关闭都会调用）。不影响 caption 最新帧。 */
  function abortAnswer(reason) {
    if (answerRun === null) return false;
    const run = answerRun;
    answerRun = null;
    try { run.controller.abort(); } catch { /* ignore */ }
    if (reason === 'stopAnswer') state.diag.answerStops += 1;
    return true;
  }

  /**
   * 提问：取最新 committed 帧派发一条 answer lane。新问题抢占旧 answer。
   * 用户文本只进本次 prompt，不写观察日志正文、不进错误信息。
   */
  async function askInternal(body) {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (text.length === 0) throw liveError('invalid_request', '提问内容不能为空');
    if (!supported) throw liveError('unsupported', '当前设备形态不支持实时视觉');
    if (!state.active) throw liveError('not_ready', '实时视觉未开启，无法基于画面回答');
    if (state.model === null) throw liveError('not_ready', '尚未解析出可用模型');
    if (state.paused) {
      throw liveError(state.pauseReason === 'sensitive' ? 'sensitive_paused' : 'budget_paused',
        state.notice || '实时视觉已暂停，请先恢复');
    }
    const image = latestCommittedImage;
    if (!image || image.data.length === 0) {
      throw liveError('no_frame', '还没有可用的已确认画面，请等屏幕出现第一帧理解后再提问');
    }
    const llm = serviceOf(ctx, 'llm');
    if (!llm || typeof llm.stream !== 'function') throw liveError('not_ready', '模型服务尚未就绪');
    const estimate = estimateRequestTokens({ text, imageBytes: image.bytes, maxTokens: ANSWER_MAX_TOKENS });
    const charge = budgetPrecharge(budget, estimate.totalTokens, nowMs());
    if (!charge.allowed) {
      pauseForBudget();
      throw liveError('budget_paused', 'token 预算已用尽，已暂停实时视觉请求');
    }
    /* 新问题抢占旧 answer（caption 最新帧不受影响）。 */
    if (answerRun !== null) {
      state.metrics.answerPreempts += 1;
      state.diag.answerPreempts += 1;
      abortAnswer('preempt');
    }
    const runId = ++answerRunId;
    const controller = new AbortController();
    const timer = setTimeout(() => { try { controller.abort(); } catch { /* ignore */ } }, ANSWER_DEADLINE_MS);
    if (typeof timer.unref === 'function') timer.unref();
    const run = { id: runId, controller, frameId: image.id, timer };
    answerRun = run;
    state.answerText = '';
    state.answerDone = false;
    state.answerSeq += 1;
    state.error = '';
    state.errorCode = '';
    state.metrics.answers += 1;
    state.diag.asks += 1;
    touch();
    diag(`实时视觉 diag：ask 帧=${image.id} 预算预扣=${charge.cost} 在途答案=${answerRunId}`);
    void runAnswerLane(run, { llm, text, image, charge });
    return snapshot();
  }

  /** 执行 answer lane：流式把增量写进 answerText/answerSeq；只有当前 run 才能写状态。 */
  async function runAnswerLane(run, args) {
    const model = state.model;
    const tailText = `用户问题：${truncate(args.text, 300)}\n`
      + '请只根据这一帧截图，用 1–3 句、不超过 120 字直接回答；如果这张截图里看不出来，就直接说“当前画面看不到”。'
      + '不要执行任何点击/输入等操作。';
    let result = null;
    try {
      result = await runCaptionLane({
        llm: args.llm,
        model,
        frame: { data: args.image.data, bytes: args.image.bytes, mediaType: args.image.mediaType, path: '', attachment: args.image.attachment },
        signal: run.controller.signal,
        observations: observationSnapshot(observations, OBSERVATION_WINDOW),
        onFirstToken: (ms) => noteFirstToken(ms),
        onDelta: (accumulated) => {
          if (answerRun !== run || state.paused) return;
          state.answerText = truncate(accumulated.trim(), 1200);
          state.answerSeq += 1;
          state.diag.answerDeltas += 1;
          touch();
        },
        tailText,
        maxTokens: ANSWER_MAX_TOKENS,
        diag,
      });
    } catch (error) {
      if (answerRun === run) {
        answerRun = null;
        state.answerDone = true;
        state.metrics.errors += 1;
        state.diag.answerErrors += 1;
        state.errorCode = error && typeof error.code === 'string' ? error.code : 'model_failed';
        state.error = truncate(error && error.message ? error.message : state.errorCode, 200);
        touch();
        diag(`实时视觉 diag：answer 失败 code=${state.errorCode}`);
      }
      return;
    } finally {
      clearTimeout(run.timer);
    }
    /* 无论是否被抢占，都按实际 usage 校正预算（预扣已发生）。 */
    if (result) budgetSettle(budget, args.charge.cost, result.usage, nowMs());
    if (answerRun !== run) { touch(); return; }
    answerRun = null;
    if (result && result.ok === true && result.text.length > 0) {
      state.answerText = truncate(result.text, 1200);
      state.answerSeq += 1;
      state.answerDone = true;
      state.error = '';
      state.errorCode = '';
      /* 观察日志只存“回答摘要 + 帧号/时间”，绝不写用户问题原文。 */
      observations = appendObservation(observations, {
        frameId: run.frameId, ts: nowMs(), text: truncate(result.text, 120), kind: 'answer',
      }, 32);
      state.diag.answerCommits += 1;
      diag(`实时视觉 diag：answer 完成 帧=${run.frameId} 字符=${result.text.length} 首token=${result.firstTokenMs}ms`);
    } else if (result && result.aborted === true) {
      /* 被抢占/停止：保留已流出的文本，标记完成，不再写入观察日志。 */
      state.answerDone = true;
      state.diag.answerStops += 1;
    } else {
      state.answerDone = true;
      state.metrics.errors += 1;
      state.diag.answerErrors += 1;
      state.errorCode = result && typeof result.finishReason === 'string' && result.finishReason.length > 0
        ? result.finishReason : 'model_failed';
      state.error = '实时视觉回答未返回有效内容';
      diag(`实时视觉 diag：answer 结束于非正常状态 code=${state.errorCode}`);
    }
    touch();
  }

  /** stop：先 abort 全部 lane（同步，满足 1s 关闭），再停录制/清帧。 */
  async function stopInternal(reason) {
    state.phase = 'stopping';
    touch();
    abortAnswer('stop');
    if (pool !== null) {
      try { pool.stop(); } catch { /* ignore */ }
      pool = null;
    }
    pendingCharges.clear();
    aggregator.reset();
    lastFrameDigest = '';
    clearFrameImages();
    const currentDir = recordDir;
    recordDir = '';
    if (pump !== null) {
      try { await pump.stopSession(); } catch { /* 清理失败不阻塞关闭 */ }
      pump = null;
    }
    if (currentDir.length > 0 || state.active) {
      try { await recordClient.stop(); } catch { /* 录制端可能已不在，忽略 */ }
    }
    if (abortProbe !== null) {
      try { abortProbe.abort(); } catch { /* ignore */ }
      abortProbe = null;
    }
    clearOutputs();
    state.active = false;
    state.phase = 'idle';
    state.error = '';
    state.errorCode = '';
    state.model = null;
    state.paused = false;
    state.pauseReason = '';
    state.notice = '';
    clearFrameImages();
    state.diag.stopped += 1;
    touch();
    if (reason) diag(`实时视觉：已停止（${reason}）`);
    return snapshot();
  }

  /** start：解析模型 → 建 lane pool → 启动录制 → 启动帧泵。 */
  async function startInternal(body) {
    if (state.active) return snapshot();
    const fps = clampFps(body && body.fps);
    state.phase = 'starting';
    state.error = '';
    state.errorCode = '';
    state.fps = fps;
    state.startedAt = nowMs();
    state.paused = false;
    state.pauseReason = '';
    state.notice = '';
    clearOutputs();
    pendingCharges.clear();
    resetSessionMetrics();
    aggregator.reset();
    lastFrameDigest = '';
    frameCounter = 0;
    clearFrameImages();
    abortAnswer('stop');
    touch();
    try {
      /* 预算已尽：不启动录制、不发请求，直接给出可展示提示。 */
      if (budget.paused) {
        throw liveError('budget_paused', 'token 预算已用尽（本分钟或本次会话），实时视觉无法启动；可在控制端点调整上限');
      }
      const model = await resolveLiveModel(ctx, diag);
      state.model = model;
      /* 80% 降级时采样率被压到 1fps；100% 已在上面的预算闸拦住。 */
      state.fps = effectiveFps(fps, budget) || fps;
      pool = buildLanePool(model);
      /* digest:true 让录制侧写 ROI 指纹 sidecar；避免静止画面被时钟/光标噪声打成变化帧。 */
      const started = await recordClient.start({ fps: state.fps, digest: true });
      recordDir = typeof started.dir === 'string' ? started.dir : '';
      if (pump === null) {
        pump = createFramePump({
          client: recordClient,
          diag,
          fps: state.fps,
          digest: true,
          onFrames: (frames) => processFrames(frames),
        });
      }
      await pump.start(started);
      state.active = true;
      state.phase = budget.degraded ? 'degraded' : 'running';
      state.diag.started += 1;
      touch();
      diag(`实时视觉：已启动 fps=${state.fps} model=${state.model.provider}/${state.model.model} workspace=${workspace}`);
      return snapshot();
    } catch (error) {
      const code = error && typeof error.code === 'string' && error.code.length > 0 ? error.code : 'model_failed';
      state.phase = 'error';
      state.errorCode = code;
      state.error = truncate(error && error.message ? error.message : String(error), 300);
      state.active = false;
      state.model = null;
      if (pool !== null) {
        try { pool.stop(); } catch { /* ignore */ }
        pool = null;
      }
      aggregator.reset();
      lastFrameDigest = '';
      touch();
      diag(`实时视觉：启动失败 code=${code}：${truncate(state.error, 200)}`);
      if (pump !== null) {
        try { await pump.stopSession(); } catch { /* ignore */ }
        pump = null;
      }
      recordDir = '';
      const wrapped = liveError(code, state.error);
      wrapped.snapshot = snapshot();
      throw wrapped;
    }
  }

  /** probe：真实一次流式请求（可选 framePath；缺省时用 CUA 截图路径）。 */
  async function probeInternal(body) {
    const requested = typeof body.framePath === 'string' && body.framePath.trim().length > 0
      ? body.framePath.trim() : '';
    const model = state.model || await resolveLiveModel(ctx, diag); // 未启动时临时解析（不写回状态）
    const llm = serviceOf(ctx, 'llm');
    let framePath = requested;
    if (framePath.length === 0) {
      framePath = await recordClient.screenshotPath();
    }
    const text = typeof body.text === 'string' ? body.text : '';
    let bytes = 0;
    try { bytes = fs.statSync(framePath).size; } catch { bytes = 0; }
    const estimate = estimateRequestTokens({ text, imageBytes: bytes, maxTokens: CAPTION_MAX_TOKENS });
    const charge = budgetPrecharge(budget, estimate.totalTokens, nowMs());
    if (!charge.allowed) {
      throw liveError('budget_paused', 'token 预算已用尽，已暂停实时视觉请求');
    }
    const controller = new AbortController();
    abortProbe = controller;
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();
    state.metrics.requests += 1;
    touch();
    try {
      const result = await runProbe({
        llm,
        model,
        frame: { path: framePath },
        text,
        signal: controller.signal,
        diag,
        attachments: serviceOf(ctx, 'attachments'),
      });
      budgetSettle(budget, charge.cost, result.usage, nowMs());
      noteFirstToken(result.firstTokenMs);
      if (result.ok === false) {
        state.metrics.errors += 1;
        throw liveError('model_failed', `probe 结束于 ${result.finishKind}（${result.finishReason || 'unknown'}）`);
      }
      return result;
    } catch (error) {
      state.metrics.errors += 1;
      touch();
      if (error && error.code) throw error;
      throw liveError('model_failed', `probe 失败：${truncate(String(error && error.message ? error.message : error), 200)}`);
    } finally {
      clearTimeout(timer);
      if (abortProbe === controller) abortProbe = null;
    }
  }

  async function handleControl(request, response) {
    if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
    if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
    if (request.method !== 'POST') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
    if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
      sendJson(response, 415, { ok: false, code: 'content_type' }); return;
    }
    let body;
    try {
      body = await readJsonBody(request, MAX_BODY_BYTES);
    } catch (error) {
      sendJson(response, 400, { ok: false, code: 'invalid_request', message: truncate(String(error && error.message ? error.message : error), 200) });
      return;
    }
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    if (action.length === 0) {
      sendJson(response, 400, { ok: false, code: 'bad_action', message: '缺少 action' });
      return;
    }
    /* 不支持形态：一律 200 + supported:false，不报 500、不做任何采集/请求。 */
    if (!supported) {
      if (action === 'probe' || action === 'start' || action === 'stop') {
        sendJson(response, 200, { ...snapshot(), ok: true, supported: false, code: '' });
        return;
      }
      if (action === 'setBudget') {
        sendJson(response, 200, { ...snapshot(), ok: true, supported: false });
        return;
      }
      if (action === 'setSpeech') {
        state.speechEnabled = body.enabled === true;
        touch();
        sendJson(response, 200, { ...snapshot(), ok: true, supported: false });
        return;
      }
      if (action === 'ask' || action === 'pause' || action === 'resume' || action === 'stopAnswer') {
        /* 不支持形态：明确 not_ready，让悬浮条回退既有伴随提问，不假装成功。 */
        sendJson(response, 200, {
          ...snapshot(), ok: false, supported: false, code: 'not_ready',
          message: '当前设备形态不支持实时视觉',
        });
        return;
      }
      if (action === 'status') { sendJson(response, 200, { ...snapshot(), ok: true, supported: false }); return; }
      sendJson(response, 200, { ...snapshot(), ok: true, supported: false, code: '' });
      return;
    }
    try {
      if (action === 'start') {
        const snap = await startInternal(body);
        sendJson(response, 200, { ...snap, ok: true, supported: true });
        return;
      }
      if (action === 'stop') {
        const snap = await stopInternal('control-stop');
        sendJson(response, 200, { ...snap, ok: true, supported: true });
        return;
      }
      if (action === 'probe') {
        const result = await probeInternal(body);
        sendJson(response, 200, { ...snapshot(), ok: true, supported: true, probe: result });
        return;
      }
      if (action === 'setBudget') {
        if (body.minuteLimitEnabled !== undefined && typeof body.minuteLimitEnabled !== 'boolean') {
          sendJson(response, 400, { ok: false, code: 'invalid_request', message: 'minuteLimitEnabled 必须是布尔值' });
          return;
        }
        if (body.minuteLimit !== undefined) {
          if (typeof body.minuteLimit !== 'number' || !Number.isFinite(body.minuteLimit) || body.minuteLimit <= 0) {
            sendJson(response, 400, { ok: false, code: 'invalid_request', message: 'minuteLimit 必须是正数' });
            return;
          }
        }
        if (body.sessionLimit !== undefined) {
          if (typeof body.sessionLimit !== 'number' || !Number.isFinite(body.sessionLimit) || body.sessionLimit <= 0) {
            sendJson(response, 400, { ok: false, code: 'invalid_request', message: 'sessionLimit 必须是正数' });
            return;
          }
        }
        /* 校验全部通过后再一次性写账本，避免非法请求留下半更新状态。 */
        if (body.minuteLimitEnabled !== undefined) budget.minuteLimitEnabled = body.minuteLimitEnabled;
        if (body.minuteLimit !== undefined) budget.minuteLimit = Math.round(body.minuteLimit);
        if (body.sessionLimit !== undefined) budget.sessionLimit = Math.round(body.sessionLimit);
        refreshBudgetFlags(budget);
        /* 上限调整后重新对账：降到已用量以下 ⇒ 预算暂停；提高上限 ⇒ 解除预算暂停。 */
        if (budget.paused) {
          pauseForBudget();
        } else if (state.paused && state.pauseReason === 'budget') {
          try { resumeInternal('setBudget'); } catch { /* 仍暂停则保持 */ }
        } else if (!state.paused && state.active && state.phase !== 'stopping' && state.phase !== 'error') {
          /* 调高上限/关闭每分钟限额后，降级阶段与提示也要同步恢复，不能残留旧 notice。 */
          state.phase = budget.degraded ? 'degraded' : 'running';
          state.notice = budget.notice || '';
        }
        touch();
        sendJson(response, 200, { ...snapshot(), ok: true, supported: true });
        return;
      }
      if (action === 'setSpeech') {
        if (typeof body.enabled !== 'boolean') {
          sendJson(response, 400, { ok: false, code: 'invalid_request', message: 'enabled 必须是布尔值' });
          return;
        }
        state.speechEnabled = body.enabled;
        touch();
        sendJson(response, 200, { ...snapshot(), ok: true, supported: true });
        return;
      }
      if (action === 'status') {
        sendJson(response, 200, { ...snapshot(), ok: true, supported: true });
        return;
      }
      if (action === 'ask') {
        const snap = await askInternal(body);
        sendJson(response, 200, { ...snap, ok: true, supported: true });
        return;
      }
      if (action === 'stopAnswer') {
        abortAnswer('stopAnswer');
        state.answerDone = true;
        state.answerSeq += 1;
        touch();
        sendJson(response, 200, { ...snapshot(), ok: true, supported: true });
        return;
      }
      if (action === 'pause') {
        const notice = typeof body.message === 'string' && body.message.length > 0
          ? truncate(body.message, 120) : '实时视觉已暂停：不再派发新的模型请求';
        const snap = markPaused('manual', notice, true);
        sendJson(response, 200, { ...snap, ok: true, supported: true });
        return;
      }
      if (action === 'resume') {
        const snap = resumeInternal('control');
        sendJson(response, 200, { ...snap, ok: true, supported: true });
        return;
      }
      sendJson(response, 400, { ok: false, code: 'bad_action', message: `未知的实时视觉操作：${truncate(action, 40)}` });
    } catch (error) {
      const code = error && typeof error.code === 'string' && error.code.length > 0 ? error.code : 'internal';
      const snap = error && error.snapshot ? error.snapshot : snapshot();
      diag(`实时视觉：操作 ${action} 失败 code=${code}：${truncate(String(error && error.message ? error.message : error), 200)}`);
      sendJson(response, httpStatusFor(code), {
        ...snap, ok: false, supported: true, code,
        message: truncate(String(error && error.message ? error.message : error), 300),
      });
    }
  }

  async function handleStatus(request, response) {
    if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
    if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
    if (request.method !== 'GET') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
    sendJson(response, 200, { ...snapshot(), ok: true });
  }

  try {
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-live/status',
      auth: 'anonymous',
      handler: handleStatus,
    });
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-live/control',
      auth: 'anonymous',
      handler: handleControl,
    });
  } catch (error) {
    diag('实时视觉：路由注册失败 ' + String(error && error.message ? error.message : error));
    return null;
  }

  /* 注册期零副作用：不读 host-ready、不建定时器、不发请求。 */
  diag(`实时视觉：已注册 supported=${supported} workspace=${workspace}`);

  return {
    supported,
    status: snapshot,
    observations: () => observationSnapshot(observations, 1024),
    /**
     * CUA 敏感护栏钩子（T029）：供后续把 CUA 工具调用转发进来。
     * 当前未接线到 dshm-computer-control.cjs（本轮范围外），见 p0-probe.md 的已知限制。
     */
    noteCuaToolCall,
    ask: (body) => askInternal(body || {}),
    /**
     * P1-6：给 CUA 动作侧共享“最新已确认帧”（只读快照；不改变实时视觉状态）。
     * 仅在视觉开启、未暂停且有已提交帧时返回；CUA 侧还会按 captured_at 校验新鲜度。
     */
    latestConfirmedFrame: () => {
      if (!state.active || state.paused || latestCommittedImage === null) return null;
      const img = latestCommittedImage;
      return {
        frameId: img.id,
        captured_at: img.captured_at,
        data: img.data,
        mediaType: img.mediaType,
        bytes: img.bytes,
        width: img.width,
        height: img.height,
        display_width: img.display_width,
        display_height: img.display_height,
      };
    },
    pause: (notice) => markPaused('manual', notice, true),
    resume: () => resumeInternal('api'),
    stopAnswer: () => { abortAnswer('stopAnswer'); state.answerDone = true; state.answerSeq += 1; touch(); return snapshot(); },
    dispose: () => {
      abortAnswer('dispose');
      if (pool !== null) {
        try { pool.stop(); } catch { /* ignore */ }
        pool = null;
      }
      if (pump !== null) {
        try { void pump.stopSession(); } catch { /* ignore */ }
        pump = null;
      }
      if (abortProbe !== null) {
        try { abortProbe.abort(); } catch { /* ignore */ }
        abortProbe = null;
      }
      clearFrameImages();
      state.active = false;
      state.phase = 'idle';
    },
  };
}

module.exports = {
  registerLiveVision,
  /* 纯函数（门禁 tools/check-live-vision.mjs 直接 require 校验） */
  liveVisionSupported,
  isLoopbackRequest,
  requestTokenFrom,
  constantTimeEqual,
  readHostReady,
  readJsonBody,
  estimateTokens,
  estimateImageTokens,
  estimateRequestTokens,
  createBudgetLedger,
  rollBudgetWindow,
  refreshBudgetFlags,
  budgetPrecharge,
  budgetSettle,
  budgetRefund,
  budgetSnapshot,
  effectiveFps,
  usageTotalTokens,
  buildSystemPrompt,
  buildLaneMessages,
  appendObservation,
  observationSnapshot,
  hasImageModality,
  pickReasoningEffort,
  selectImageModelFromCatalog,
  frameSeqOf,
  listNewFrames,
  consumedFramePaths,
  mediaTypeOfPath,
  readRecordingMeta,
  percentile,
  createLiveState,
  createCuaRecordClient,
  createFramePump,
  runProbe,
  resolveLiveModel,
  runCaptionLane,
  createLanePool,
  createLatestWinsAggregator,
  shouldCommitCaption,
  digestSidecarPath,
  byteSampleDigest,
  resolveFrameDigest,
  frameChangeDecision,
  frameDispatchGate,
  liveSensitiveCategoryOf,
  sensitiveCategorySource,
  defaultSensitiveSettings,
  cuaAppRefBundle,
  /* 常量 */
  SYSTEM_PROMPT_PREFIX,
  BUDGET_DEFAULTS,
  LIVE_ERROR_CODES,
  LANE_COUNT,
  LANE_MAX_QUEUE,
  LANE_DEADLINE_MS,
  DIGEST_SIDECAR_SUFFIX,
  OBSERVATION_WINDOW,
  MAX_LANE_IMAGES,
  CAPTION_MAX_TOKENS,
  ANSWER_MAX_TOKENS,
  ANSWER_DEADLINE_MS,
  DEGRADED_MIN_INTERVAL_MS,
  FRAME_IMAGE_CACHE,
  MAX_BODY_BYTES,
  RECORD_MAX_FRAMES,
  RECORD_RESTART_AT,
};
