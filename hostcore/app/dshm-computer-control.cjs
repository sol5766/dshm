'use strict';
/*
 * 电脑控制（Computer Use / CUA）—— 宿主侧唯一编排者（仅 entry / 2in1）。
 *
 * 分层（见 JD/DSHM-本机电脑控制CUA-开发设计与落地方案-20261216.md）：
 *   - 工具插件 `dshm-computer-control-tools` 只把 computer_* 薄转发到本模块 HTTP；
 *   - 本模块负责工具语义 → op 白名单编排、文件桥客户端、token/超时/坐标换算、
 *     策略（enabled / 双权限 / 敏感应用）、审计与空闲回收；
 *   - `:cua` 进程（entry 的 CuaHelperAbility + ComputerControlService）只按白名单解释 op。
 *
 * 文件桥目录：`<DSHM_HOME>/../../computer-control`（= `<filesDir>/computer-control`，
 * 与 ArkTS CuaHelperAbility 的 `${context.filesDir}/computer-control` 同目录）。
 * 状态所有权：token/status 只由 ArkTS 写；cmd/ack/start.request/permission.request 由本模块写
 * （permission.request 仅经面板/权限请求路径写入，:cua 1s 轮询消费）。
 *
 * 约束：不提供任意 shell；不记录输入原文、截图内容或 token；冷启动不拉起 :cua、不弹授权框。
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const BRIDGE_DIR_NAME = 'computer-control';
const TOKEN_FILE = 'token.json';
const STATUS_FILE = 'status.json';
const START_REQUEST_FILE = 'start.request';
const PERMISSION_REQUEST_FILE = 'permission.request';
const PERMISSION_PROBE_FILE = 'permission-probe.json';
/* 主进程探针按 5s 心跳刷新 updatedAt；30s 未更新才视为陈旧，回退到 :cua status.json / 未知。 */
const PERMISSION_PROBE_STALE_MS = 30 * 1000;
const CMD_PREFIX = 'cmd-';
const ACK_PREFIX = 'ack-';
/* 文件桥 ack 轮询：10ms 一次，并先读再睡，避免每次点击白等一个固定 25ms 间隔。 */
const POLL_MS = 10;
const MAX_OPS_PER_COMMAND = 500;
const MAX_TEXT_LENGTH = 5000;
const WHEEL_NOTCHES_PER_PAGE = 3;
const IDLE_SHUTDOWN_MS = 120 * 1000;
const VERIFY_INTERVAL_MS = 80;
const VERIFY_INTERVAL_MAX_MS = 300;
const VERIFY_STABLE_MS = 300;
const VERIFY_TIMEOUT_DEFAULT_MS = 2000;
const VERIFY_TIMEOUT_MIN_MS = 300;
const VERIFY_TIMEOUT_MAX_MS = 10000;
const WAIT_TIMEOUT_DEFAULT_MS = 3000;
const WAIT_TIMEOUT_MAX_MS = 10000;
const ZOOM_DEFAULT_FACTOR = 2;
const ZOOM_MIN_FACTOR = 1;
const ZOOM_MAX_FACTOR = 4;
const PROGRESS_GUARD_DEFAULTS = {
  failureThreshold: 4,
  windowMs: 60 * 1000,
  cooldownMs: 30 * 1000,
};
const PROGRESS_GUARD_EXEMPT = new Set(['computer_stop', 'computer_request_access', 'computer_list_apps']);
/* 屏幕摘要默认忽略的边缘比例：上边缘状态栏/时钟、下边缘手势提示条；可在 settings.observe.digestIgnore 覆盖。 */
const DIGEST_IGNORE_DEFAULTS = { top: 0.015, bottom: 0.005, left: 0, right: 0 };
/* 同目标重复动作保护：窗口内连续同一目标（坐标/等待）达到阈值后拒绝，逼模型重新观察。 */
const ACTION_GUARD_WINDOW_MS = 20 * 1000;
const ACTION_GUARD_SAME_LIMIT = 3;
/* P0-1：动作新鲜度与命令生命周期（借鉴 FRIDAY 的帧/指令时序约束，阈值适配 DSHM 按需截图）。 */
const SHOT_MAX_AGE_DEFAULT_MS = 15000;
const SHOT_MAX_AGE_MIN_MS = 500;
const SHOT_MAX_AGE_MAX_MS = 120000;
const COMMAND_TTL_DEFAULT_MS = 60000;
const COMMAND_CACHE_MAX = 64;
const MUTATING_TOOL_SET = new Set([
  'computer_click',
  'computer_drag',
  'computer_scroll',
  'computer_type',
  'computer_paste',
  'computer_key',
  'computer_actions',
]);
const MEMORY_MAX_ENTRIES = 128;
const MEMORY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MEMORY_MAX_ASPECT_DELTA = 0.15;
const CUA_HARD_FAILURE_CODES = new Set([
  'helper_unavailable',
  'permission_needed',
  'timeout',
  'window_layout_unavailable',
  'screenshot_unavailable',
  'action_unavailable',
  'element_unavailable',
  'not_settable',
  'not_selectable',
  'ocr_unavailable',
]);

/**
 * CUA 外层进度熔断：滚动窗口内硬失败累计到阈值后，短时拒绝继续派发，
 * 但保留 stop / request_access / list_apps 作为人工逃生与只读确认通道。
 */
function createCuaProgressGuard(options = {}) {
  const threshold = Number.isInteger(options.failureThreshold)
    ? Math.min(12, Math.max(2, options.failureThreshold)) : PROGRESS_GUARD_DEFAULTS.failureThreshold;
  const windowMs = Number.isFinite(Number(options.windowMs))
    ? Math.max(1000, Number(options.windowMs)) : PROGRESS_GUARD_DEFAULTS.windowMs;
  const cooldownMs = Number.isFinite(Number(options.cooldownMs))
    ? Math.max(1000, Number(options.cooldownMs)) : PROGRESS_GUARD_DEFAULTS.cooldownMs;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  let failures = [];
  let lastCode = '';
  let totalHardFailures = 0;
  let openUntil = 0;
  const prune = (now) => {
    failures = failures.filter((at) => now - at <= windowMs);
  };
  const snapshot = (now = nowFn()) => {
    prune(now);
    const open = openUntil > now;
    return {
      open,
      remainingMs: open ? Math.max(0, openUntil - now) : 0,
      recentFailures: failures.length,
      threshold,
      windowMs,
      cooldownMs,
      totalHardFailures,
      lastCode,
    };
  };
  const check = (toolName, now = nowFn()) => {
    if (PROGRESS_GUARD_EXEMPT.has(toolName)) return null;
    if (openUntil > 0 && openUntil <= now) openUntil = 0;
    if (openUntil > now) {
      const seconds = Math.max(1, Math.ceil((openUntil - now) / 1000));
      return {
        code: 'cua_circuit_open',
        message: `电脑控制连续失败已熔断（${lastCode || 'hard_failure'}），约 ${seconds}s 后可重试；`
          + '请先调用 computer_request_access 确认权限/连接状态，或让用户检查后再继续，不要继续盲目重试',
      };
    }
    return null;
  };
  const recordFailure = (code, now = nowFn()) => {
    if (!CUA_HARD_FAILURE_CODES.has(code)) return snapshot(now);
    prune(now);
    failures.push(now);
    totalHardFailures += 1;
    lastCode = code;
    if (failures.length >= threshold) {
      openUntil = now + cooldownMs;
      failures = [];
    }
    return snapshot(now);
  };
  const reset = () => {
    failures = [];
    lastCode = '';
    totalHardFailures = 0;
    openUntil = 0;
  };
  return { check, recordFailure, snapshot, reset, threshold, windowMs, cooldownMs };
}

/**
 * P0-3：同一目标重复动作保护（与硬失败熔断互补）。
 *   · 上一次同目标的动作已确认 changed:false ⇒ 立即拒绝再次执行，要求重新截图/换策略；
 *   · 同目标在窗口内累计达到上限 ⇒ 拒绝，避免模型"点不动就再点一次"的死循环。
 */
function createCuaActionGuard(options = {}) {
  const windowMs = Number.isFinite(Number(options.windowMs))
    ? Math.max(1000, Number(options.windowMs)) : ACTION_GUARD_WINDOW_MS;
  const limit = Number.isInteger(options.limit)
    ? Math.min(6, Math.max(2, options.limit)) : ACTION_GUARD_SAME_LIMIT;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  let last = null;
  const check = (key, now = nowFn()) => {
    if (typeof key !== 'string' || key.length === 0 || last === null) return null;
    if (last.key !== key || now - last.at > windowMs) return null;
    if (last.changed === false) {
      return {
        code: 'stale_action',
        message: '上一次对同一目标的操作没有引起画面变化（changed:false）；'
          + '请先重新截图确认当前状态，再换策略或换目标，不要重复同一动作',
      };
    }
    if (last.count >= limit - 1) {
      return {
        code: 'repeat_action_denied',
        message: `同一目标在 ${Math.round(windowMs / 1000)}s 内已连续操作 ${last.count + 1} 次；`
          + '请先 computer_get_state 重新观察或 computer_zoom 放大确认，不要继续重复',
      };
    }
    return null;
  };
  const record = (key, changed, now = nowFn()) => {
    if (typeof key !== 'string' || key.length === 0) return;
    if (last !== null && last.key === key && now - last.at <= windowMs) {
      last.count += 1;
      last.at = now;
      last.changed = changed === true ? true : (changed === false ? false : last.changed);
      return;
    }
    last = { key, at: now, count: 1, changed: changed === true ? true : (changed === false ? false : null) };
  };
  const reset = () => { last = null; };
  return { check, record, reset, snapshot: () => (last === null ? null : { ...last }), windowMs, limit };
}

function normalizeSearchText(text) {
  return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function bigramDice(a, b) {
  if (a.length === 0 || b.length === 0) return 0;
  if (a.length === 1 || b.length === 1) {
    return a === b ? 1 : 0;
  }
  const bigrams = (value) => {
    const map = new Map();
    for (let i = 0; i < value.length - 1; i += 1) {
      const gram = value.slice(i, i + 2);
      map.set(gram, (map.get(gram) || 0) + 1);
    }
    return map;
  };
  const left = bigrams(a);
  const right = bigrams(b);
  let overlap = 0;
  for (const [gram, count] of left.entries()) {
    overlap += Math.min(count, right.get(gram) || 0);
  }
  return (2 * overlap) / ((a.length - 1) + (b.length - 1));
}

function textSimilarity(query, candidate) {
  const q = normalizeSearchText(query);
  const c = normalizeSearchText(candidate);
  if (q.length === 0 || c.length === 0) return 0;
  if (q === c) return 1;
  if (c.includes(q)) {
    const ratio = q.length / c.length;
    return 0.88 + Math.min(0.1, ratio * 0.1);
  }
  if (q.includes(c) && c.length >= 2) {
    const ratio = c.length / q.length;
    return 0.74 + Math.min(0.14, ratio * 0.14);
  }
  return bigramDice(q, c);
}

function scoreOcrCandidates(raw, query, minScore, maxResults) {
  const lines = Array.isArray(raw?.lines) ? raw.lines : [];
  const matches = [];
  const addCandidate = (text, box, source) => {
    const cleaned = String(text || '').trim();
    if (cleaned.length === 0) return;
    const score = Math.min(1, Math.max(0, textSimilarity(query, cleaned)));
    if (score < minScore) return;
    const x = Number(box?.x) || 0;
    const y = Number(box?.y) || 0;
    const width = Math.max(0, Number(box?.width) || 0);
    const height = Math.max(0, Number(box?.height) || 0);
    if (width <= 0 || height <= 0) return;
    const center = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    matches.push({
      text: cleaned,
      score: Math.round(score * 1000) / 1000,
      source,
      bbox: { x, y, width, height },
      center,
      target: { x: center.x, y: center.y },
    });
  };
  for (const line of lines) {
    addCandidate(line?.text, line, 'line');
    const words = Array.isArray(line?.words) ? line.words : [];
    for (const word of words) addCandidate(word?.text, word, 'word');
  }
  matches.sort((a, b) => b.score - a.score || b.bbox.width * b.bbox.height - a.bbox.width * a.bbox.height);
  const seen = new Set();
  const unique = [];
  for (const match of matches) {
    const key = `${match.text}|${match.center.x}|${match.center.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(match);
    if (unique.length >= maxResults) break;
  }
  return unique;
}

function normalizeMemoryLabel(text) {
  return String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * 已验证控件记忆：只存语义标签与相对几何，不保存用户输入/聊天/剪贴板内容。
 * 屏幕宽高比变化超过 15% 时拒绝投影旧坐标，避免盲点。
 */
function createControlMemoryStore(file, options = {}) {
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const read = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
      return { version: 1, entries };
    } catch {
      return { version: 1, entries: [] };
    }
  };
  const write = (data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const prune = (data) => {
    const now = nowFn();
    data.entries = data.entries.filter((entry) => entry
      && typeof entry.bundle_id === 'string' && typeof entry.label === 'string'
      && typeof entry.normalized_label === 'string'
      && entry.relative && typeof entry.relative === 'object'
      && now - (Number(entry.updatedAt) || 0) <= MEMORY_TTL_MS);
    return data;
  };
  const list = (bundleId) => {
    const data = prune(read());
    return data.entries
      .filter((entry) => !bundleId || entry.bundle_id === bundleId)
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
      .slice(0, 50);
  };
  const remember = ({ bundleId, label, relative, aspect }) => {
    const data = prune(read());
    const normalizedLabel = normalizeMemoryLabel(label);
    const entry = {
      bundle_id: bundleId,
      label: String(label).trim(),
      normalized_label: normalizedLabel,
      relative,
      aspect: Math.round(Number(aspect) * 10000) / 10000,
      updatedAt: nowFn(),
    };
    data.entries = data.entries.filter((item) => !(item.bundle_id === bundleId && item.normalized_label === normalizedLabel));
    data.entries.push(entry);
    data.entries.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    if (data.entries.length > MEMORY_MAX_ENTRIES) data.entries = data.entries.slice(0, MEMORY_MAX_ENTRIES);
    write(data);
    return entry;
  };
  const recall = ({ bundleId, label, width, height }) => {
    const data = prune(read());
    const targetLabel = normalizeMemoryLabel(label);
    const candidates = data.entries.filter((entry) => entry.bundle_id === bundleId);
    let best = null;
    let bestScore = 0;
    for (const entry of candidates) {
      const score = entry.normalized_label === targetLabel ? 1 : textSimilarity(label, entry.label);
      if (score > bestScore) {
        best = entry;
        bestScore = score;
      }
    }
    if (!best || bestScore < 0.8) return { status: 'not_found', reusable: false, resolved_rect: null };
    const currentAspect = width / Math.max(1, height);
    const savedAspect = Number(best.aspect) > 0 ? Number(best.aspect) : 1;
    const aspectDelta = Math.abs(currentAspect - savedAspect) / savedAspect;
    if (aspectDelta > MEMORY_MAX_ASPECT_DELTA) {
      return {
        status: 'mismatch', reusable: false, resolved_rect: null,
        reason: 'aspect_changed', aspect_delta: Math.round(aspectDelta * 1000) / 1000,
      };
    }
    const rect = {
      x: Math.round(best.relative.x * width),
      y: Math.round(best.relative.y * height),
      width: Math.max(1, Math.round(best.relative.width * width)),
      height: Math.max(1, Math.round(best.relative.height * height)),
    };
    return {
      status: 'ok', reusable: true, score: Math.round(bestScore * 1000) / 1000,
      label: best.label, resolved_rect: rect,
      target: { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) },
    };
  };
  const forget = ({ bundleId, label }) => {
    const data = prune(read());
    const targetLabel = normalizeMemoryLabel(label);
    const before = data.entries.length;
    data.entries = data.entries.filter((entry) => !(entry.bundle_id === bundleId && entry.normalized_label === targetLabel));
    const removed = before - data.entries.length;
    if (removed > 0 || data.entries.length !== before) write(data);
    return removed;
  };
  return { list, remember, recall, forget };
}

/**
 * P0-1：校验动作所依据的截图是否仍然新鲜。
 * - 显式 shot_seq 必须等于最新截图序号；不传则校验最新截图年龄；
 * - max_age_ms 可用工具参数或 settings.observe.shotMaxAgeMs 覆盖。
 * @returns {{ shot_seq: number, age_ms: number, max_age_ms: number }}
 */
function checkShotFreshness(shot, args, settings, now = Date.now()) {
  if (shot === null || typeof shot !== 'object' || !(Number(shot.width) > 0)
    || !(Number(shot.height) > 0) || !(Number(shot.seq) > 0)) {
    throw fail('screenshot_required', '还没有可用截图：请先调用 computer_get_state({include_screenshot:true}) 获取当前界面与坐标');
  }
  const a = isPlainObject(args) ? args : {};
  if (a.shot_seq !== undefined && a.shot_seq !== null) {
    const seq = Number(a.shot_seq);
    if (!Number.isInteger(seq) || seq <= 0) {
      throw fail('invalid_request', 'shot_seq 必须是正整数（来自 computer_get_state 返回的 shot_seq）');
    }
    if (seq !== Number(shot.seq)) {
      throw fail('stale_frame', `动作引用的截图 shot_seq=${seq} 已过期（当前最新 ${shot.seq}）；请基于最新截图重新确认坐标，不要使用旧图操作`);
    }
  }
  const configured = settings && isPlainObject(settings.observe)
    ? settings.observe.shotMaxAgeMs : undefined;
  const fallback = clampNumber(configured, SHOT_MAX_AGE_MIN_MS, SHOT_MAX_AGE_MAX_MS, SHOT_MAX_AGE_DEFAULT_MS);
  const maxAge = a.max_age_ms !== undefined
    ? clampNumber(a.max_age_ms, SHOT_MAX_AGE_MIN_MS, SHOT_MAX_AGE_MAX_MS, fallback)
    : fallback;
  const capturedAt = Number(shot.captured_at);
  const age = Number.isFinite(capturedAt) && capturedAt > 0 ? Math.max(0, now - capturedAt) : maxAge + 1;
  if (age > maxAge) {
    throw fail('stale_frame', `最新截图已超过鲜度上限（${age}ms > ${maxAge}ms）；请先 computer_get_state 重新截图再操作`);
  }
  return { shot_seq: Number(shot.seq), age_ms: age, max_age_ms: maxAge };
}

/** P0-1：有界命令幂等缓存（command_id → 上次结果/失败；TTL 内不重放旧动作）。 */
function createCommandCache(options = {}) {
  const ttlMs = Number.isFinite(Number(options.ttlMs)) && Number(options.ttlMs) > 0
    ? Math.round(Number(options.ttlMs)) : COMMAND_TTL_DEFAULT_MS;
  const max = Number.isInteger(options.max) && options.max > 0 ? Math.min(512, options.max) : COMMAND_CACHE_MAX;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const entries = new Map();
  const prune = (now = nowFn()) => {
    for (const [id, entry] of entries.entries()) {
      if (now - entry.at > ttlMs) entries.delete(id);
    }
  };
  const get = (id, now = nowFn()) => {
    if (typeof id !== 'string' || id.length === 0) return null;
    prune(now);
    const entry = entries.get(id);
    if (entry === undefined) return null;
    return { at: entry.at, value: entry.value };
  };
  const put = (id, value, now = nowFn()) => {
    if (typeof id !== 'string' || id.length === 0) return;
    prune(now);
    entries.delete(id);
    entries.set(id, { at: now, value });
    while (entries.size > max) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  };
  const clear = () => entries.clear();
  return { get, put, clear, prune, snapshot: (now = nowFn()) => { prune(now); return { size: entries.size, ttlMs, max }; } };
}

const SETTINGS_DEFAULTS = {
  enabled: false,
  observe: { maxImageWidth: 1280, jpegQuality: 60, digestIgnore: { ...DIGEST_IGNORE_DEFAULTS }, shotMaxAgeMs: SHOT_MAX_AGE_DEFAULT_MS },
  timeouts: { bridgeMs: 10000, commandMs: 30000, actionMs: 15000 },
  policy: {
    denyBundles: ['com.dshm.dshmbeta', 'com.dshm.dshclient'],
    confirmDangerous: true,
    maxTextLength: MAX_TEXT_LENGTH,
    sensitiveFailClosed: true,
  },
  cache: { shotsTtlHours: 24, maxFiles: 200 },
};

/*
 * P0-5：高风险类别（可被 settings.policy.sensitiveCategories 覆盖/扩展）。
 * 命中即 fail-closed，交还用户手动操作；宁可少做一步，也不把密码/支付界面交给模型。
 * 只做模式匹配，不枚举"完整应用名单"——未列出的应用不会因此被误伤。
 */
const SENSITIVE_CATEGORY_DEFAULTS = {
  banking: [
    'com.icbc.*', 'com.ccb.*', 'com.abchina.*', 'com.bankcomm.*',
    'com.cmbchina.*', 'com.spdb.*', 'com.citicbank.*', 'com.psbc.*',
  ],
  payment: ['com.huawei.wallet', 'com.unionpay.*', 'com.alipay.*', 'com.tencent.mobileqq.wallet'],
  password_manager: ['com.huawei.password*', 'com.bitwarden.*', 'com.onepassword.*', 'com.agilebits.*'],
};

const TOOL_NAMES = [
  'computer_request_access',
  'computer_stop',
  'computer_list_apps',
  'computer_list_windows',
  'computer_get_state',
  'computer_find_text',
  'computer_zoom',
  'computer_wait',
  'computer_memory',
  'computer_click',
  'computer_drag',
  'computer_scroll',
  'computer_type',
  'computer_paste',
  'computer_key',
  'computer_perform_action',
  'computer_set_value',
  'computer_select_text',
  'computer_record_start',
  'computer_record_stop',
  'computer_actions',
  'computer_journal',
];
const TOOL_NAME_SET = new Set(TOOL_NAMES);

/* 公开 SDK 无法枚举已安装应用：只列真机常用入口，不冒充完整列表。 */
const CURATED_APPS = [
  { name: '海泰浏览器', bundle_id: 'com.haitai.htbrowser' },
  { name: '微信', bundle_id: 'com.tencent.wechat.pc' },
  { name: 'QQ', bundle_id: 'com.tencent.harmonyqq' },
  { name: 'Default Browser', bundle_id: 'com.huawei.hmos.browser' },
  { name: 'Chromium', bundle_id: 'com.huawei.ohos_chromium' },
  { name: 'Settings', bundle_id: 'com.huawei.hmos.settings', ability: 'com.huawei.hmos.settings.MainAbility' },
  { name: 'Files', bundle_id: 'com.huawei.hmos.files' },
  { name: 'Notepad', bundle_id: 'com.huawei.hmos.notepad' },
  { name: 'Calculator', bundle_id: 'com.huawei.hmos.calculator' },
];
const APP_ALIASES = new Map([
  ['海泰浏览器', 'com.haitai.htbrowser'],
  ['haitai', 'com.haitai.htbrowser'],
  ['haitai browser', 'com.haitai.htbrowser'],
  ['htbrowser', 'com.haitai.htbrowser'],
  ['微信', 'com.tencent.wechat.pc'],
  ['wechat', 'com.tencent.wechat.pc'],
  ['weixin', 'com.tencent.wechat.pc'],
  ['qq', 'com.tencent.harmonyqq'],
  ['default browser', 'com.huawei.hmos.browser'],
  ['browser', 'com.huawei.hmos.browser'],
  ['华为浏览器', 'com.huawei.hmos.browser'],
  ['系统设置', 'com.huawei.hmos.settings'],
  ['文件管理', 'com.huawei.hmos.files'],
  ['浏览器', 'com.huawei.hmos.browser'],
  ['默认浏览器', 'com.huawei.hmos.browser'],
  ['chromium', 'com.huawei.ohos_chromium'],
  ['settings', 'com.huawei.hmos.settings'],
  ['设置', 'com.huawei.hmos.settings'],
  ['files', 'com.huawei.hmos.files'],
  ['文件', 'com.huawei.hmos.files'],
  ['notepad', 'com.huawei.hmos.notepad'],
  ['notes', 'com.huawei.hmos.notepad'],
  ['记事本', 'com.huawei.hmos.notepad'],
  ['calculator', 'com.huawei.hmos.calculator'],
  ['计算器', 'com.huawei.hmos.calculator'],
  ['harmonyos desktop', 'ohos.desktop'],
  ['desktop', 'ohos.desktop'],
  ['桌面', 'ohos.desktop'],
]);

const CHAR_KEY_TABLE = (() => {
  const table = new Map();
  for (let code = 97; code <= 122; code += 1) {
    const lower = String.fromCharCode(code);
    table.set(lower, { key: lower, shift: false });
    table.set(lower.toUpperCase(), { key: lower, shift: true });
  }
  for (let code = 48; code <= 57; code += 1) {
    const digit = String.fromCharCode(code);
    table.set(digit, { key: digit, shift: false });
  }
  const pairs = [
    [' ', 'space', false], ['`', '`', false], ['~', '`', true],
    ['-', '-', false], ['_', '-', true], ['=', '=', false], ['+', '=', true],
    ['[', '[', false], ['{', '[', true], [']', ']', false], ['}', ']', true],
    ['\\', '\\', false], ['|', '\\', true], [';', ';', false], [':', ';', true],
    ["'", "'", false], ['"', "'", true], [',', ',', false], ['<', ',', true],
    ['.', '.', false], ['>', '.', true], ['/', '/', false], ['?', '/', true],
    ['!', '1', true], ['@', '2', true], ['#', '3', true], ['$', '4', true],
    ['%', '5', true], ['^', '6', true], ['&', '7', true], ['*', '8', true],
    ['(', '9', true], [')', '0', true],
  ];
  for (const [char, key, shift] of pairs) table.set(char, { key, shift });
  return table;
})();

const MODIFIER_ALIASES = new Map([
  ['ctrl', 'ctrl_left'], ['control', 'ctrl_left'],
  ['alt', 'alt_left'], ['option', 'alt_left'],
  ['shift', 'shift_left'],
  ['win', 'meta_left'], ['meta', 'meta_left'],
  ['cmd', 'meta_left'], ['command', 'meta_left'],
  ['control_l', 'ctrl_left'], ['ctrl_l', 'ctrl_left'],
  ['shift_l', 'shift_left'], ['alt_l', 'alt_left'], ['option_l', 'alt_left'],
  ['meta_l', 'meta_left'], ['cmd_l', 'meta_left'], ['command_l', 'meta_left'],
  ['super', 'meta_left'],
]);
const NAMED_KEY_ALIASES = new Map([
  ['enter', 'enter'], ['return', 'enter'], ['esc', 'escape'], ['escape', 'escape'],
  ['tab', 'tab'], ['backspace', 'backspace'], ['delete', 'delete'], ['del', 'delete'],
  ['space', 'space'], ['up', 'dpad_up'], ['down', 'dpad_down'], ['left', 'dpad_left'], ['right', 'dpad_right'],
  ['arrowup', 'dpad_up'], ['arrowdown', 'dpad_down'], ['arrowleft', 'dpad_left'], ['arrowright', 'dpad_right'],
  ['up_arrow', 'dpad_up'], ['down_arrow', 'dpad_down'], ['left_arrow', 'dpad_left'], ['right_arrow', 'dpad_right'],
  ['home', 'move_home'], ['end', 'move_end'], ['pageup', 'page_up'], ['pagedown', 'page_down'],
  ['ctrl', 'ctrl_left'], ['control', 'ctrl_left'], ['alt', 'alt_left'], ['option', 'alt_left'],
  ['shift', 'shift_left'], ['win', 'meta_left'], ['meta', 'meta_left'], ['cmd', 'meta_left'],
  ['command', 'meta_left'], ['control_l', 'ctrl_left'], ['ctrl_l', 'ctrl_left'], ['shift_l', 'shift_left'],
  ['alt_l', 'alt_left'], ['option_l', 'alt_left'], ['meta_l', 'meta_left'], ['cmd_l', 'meta_left'],
  ['command_l', 'meta_left'], ['super', 'meta_left'],
]);

class ComputerControlError extends Error {
  constructor(code, message, actionSent = false) {
    super(message);
    this.name = 'ComputerControlError';
    this.code = code;
    this.actionSent = actionSent;
  }
}

function fail(code, message, actionSent = false) {
  return new ComputerControlError(code, message, actionSent);
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}
function writeJsonAtomic(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function bridgeDirFor(home) {
  return path.resolve(home, '../../', BRIDGE_DIR_NAME);
}

function normalizeSettings(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const observe = isPlainObject(src.observe) ? src.observe : {};
  const timeouts = isPlainObject(src.timeouts) ? src.timeouts : {};
  const policy = isPlainObject(src.policy) ? src.policy : {};
  const cache = isPlainObject(src.cache) ? src.cache : {};
  const deny = Array.isArray(policy.denyBundles)
    ? policy.denyBundles.filter((item) => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
    : [...SETTINGS_DEFAULTS.policy.denyBundles];
  const ignoreRaw = isPlainObject(observe.digestIgnore) ? observe.digestIgnore : {};
  const ignoreRatio = (value, fallback) => {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(0.4, Math.max(0, Math.round(num * 10000) / 10000));
  };
  const categories = {};
  for (const key of Object.keys(SENSITIVE_CATEGORY_DEFAULTS)) {
    categories[key] = [...SENSITIVE_CATEGORY_DEFAULTS[key]];
  }
  if (isPlainObject(policy.sensitiveCategories)) {
    for (const key of Object.keys(policy.sensitiveCategories)) {
      const list = policy.sensitiveCategories[key];
      if (Array.isArray(list)) {
        categories[key] = list.filter((item) => typeof item === 'string' && item.trim() !== '')
          .map((item) => item.trim());
      }
    }
  }
  return {
    enabled: src.enabled === true,
    observe: {
      maxImageWidth: clampNumber(observe.maxImageWidth, 640, 2560, 1280),
      jpegQuality: clampNumber(observe.jpegQuality, 30, 95, 60),
      shotMaxAgeMs: clampNumber(observe.shotMaxAgeMs, SHOT_MAX_AGE_MIN_MS, SHOT_MAX_AGE_MAX_MS, SHOT_MAX_AGE_DEFAULT_MS),
      digestIgnore: {
        top: ignoreRatio(ignoreRaw.top, DIGEST_IGNORE_DEFAULTS.top),
        bottom: ignoreRatio(ignoreRaw.bottom, DIGEST_IGNORE_DEFAULTS.bottom),
        left: ignoreRatio(ignoreRaw.left, DIGEST_IGNORE_DEFAULTS.left),
        right: ignoreRatio(ignoreRaw.right, DIGEST_IGNORE_DEFAULTS.right),
      },
    },
    timeouts: {
      bridgeMs: clampNumber(timeouts.bridgeMs, 1000, 30000, 10000),
      commandMs: clampNumber(timeouts.commandMs, 3000, 60000, 30000),
      actionMs: clampNumber(timeouts.actionMs, 3000, 30000, 15000),
    },
    policy: {
      denyBundles: deny,
      confirmDangerous: policy.confirmDangerous !== false,
      maxTextLength: clampNumber(policy.maxTextLength, 100, MAX_TEXT_LENGTH, MAX_TEXT_LENGTH),
      sensitiveFailClosed: policy.sensitiveFailClosed !== false,
      sensitiveCategories: categories,
    },
    cache: {
      shotsTtlHours: clampNumber(cache.shotsTtlHours, 1, 168, 24),
      maxFiles: clampNumber(cache.maxFiles, 10, 1000, 200),
    },
  };
}

function parseKeyChord(text) {
  return String(text ?? '')
    .split('+')
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length > 0)
    .map((token) => {
      const named = NAMED_KEY_ALIASES.get(token);
      if (named) return named;
      const char = CHAR_KEY_TABLE.get(token);
      if (char) return char.key;
      throw fail('invalid_request', `unknown key token: ${token}`);
    });
}

function modifiersToKeyNames(modifiers) {
  if (modifiers === undefined || modifiers === null || modifiers === '') return [];
  const list = Array.isArray(modifiers) ? modifiers : String(modifiers).split('+');
  return list
    .map((token) => String(token).trim().toLowerCase())
    .filter((token) => token.length > 0)
    .map((token) => {
      const named = MODIFIER_ALIASES.get(token) ?? NAMED_KEY_ALIASES.get(token);
      if (named) return named;
      const char = CHAR_KEY_TABLE.get(token);
      if (char) return char.key;
      throw fail('invalid_request', `unknown modifier: ${token}`);
    });
}

function charToKeyOps(char) {
  const entry = CHAR_KEY_TABLE.get(char);
  if (!entry) return undefined;
  const ops = [];
  if (entry.shift) ops.push({ op: 'key_down', key: 'shift_left' });
  ops.push({ op: 'key_down', key: entry.key });
  ops.push({ op: 'key_up', key: entry.key });
  if (entry.shift) ops.push({ op: 'key_up', key: 'shift_left' });
  return ops;
}

/**
 * 官方 CUA 协议把 key 与 modifiers 分开传；这里解析成 host key token。
 * 支持单字符（含大写/符号自动补 Shift）与常见命名键（Return/Escape/ArrowUp/PageDown 等）。
 */
function cuaSingleKey(key) {
  const raw = String(key ?? '').trim();
  if (raw.length === 0) throw fail('invalid_request', 'key must be non-empty');
  if (raw.length === 1) {
    const entry = CHAR_KEY_TABLE.get(raw) ?? CHAR_KEY_TABLE.get(raw.toLowerCase());
    if (!entry) throw fail('invalid_request', `unsupported key: ${raw}`);
    return { token: entry.key, shift: entry.shift === true };
  }
  const lower = raw.toLowerCase().replace(/\s+/g, '');
  const named = NAMED_KEY_ALIASES.get(lower) ?? NAMED_KEY_ALIASES.get(lower.replace(/[_-]/g, ''));
  if (named) return { token: named, shift: false };
  throw fail('invalid_request', `unsupported key: ${raw}`);
}

function cuaKeyOps(key, modifiers, direction) {
  const resolved = cuaSingleKey(key);
  const mods = modifiersToKeyNames(modifiers ?? []);
  if (direction === 'down' || direction === 'up') {
    const seq = [];
    if (resolved.shift) seq.push('shift_left');
    seq.push(resolved.token);
    if (direction === 'down') return seq.map((token) => ({ op: 'key_down', key: token }));
    return [...seq].reverse().map((token) => ({ op: 'key_up', key: token }));
  }
  const chord = [];
  const seen = new Set();
  const add = (token) => {
    if (seen.has(token)) return;
    seen.add(token);
    chord.push(token);
  };
  for (const mod of mods) add(mod);
  if (resolved.shift) add('shift_left');
  add(resolved.token);
  if (chord.length > 5) throw fail('invalid_request', 'at most 5 keys can be held simultaneously');
  const ops = [];
  for (const token of chord) ops.push({ op: 'key_down', key: token });
  for (const token of [...chord].reverse()) ops.push({ op: 'key_up', key: token });
  return ops;
}

function buttonOf(mouseButton) {
  const value = mouseButton ?? 'left';
  if (value === 'left' || value === 'l') return 0;
  if (value === 'middle' || value === 'm') return 1;
  if (value === 'right' || value === 'r') return 2;
  throw fail('invalid_request', `unsupported mouse_button: ${String(mouseButton)}`);
}

function wheelOps(direction, amount) {
  const pages = Math.min(Math.max(Number(amount) || 1, 0), 100);
  const notches = Math.round(pages * WHEEL_NOTCHES_PER_PAGE);
  if (notches === 0) return [];
  const axis = direction === 'left' || direction === 'right' ? 'horizontal' : 'vertical';
  const sign = direction === 'up' || direction === 'left' ? -1 : 1;
  return [{ op: 'wheel', axis, value: sign * notches }];
}

function requireCoordinateTarget(target, toolName) {
  if (!isPlainObject(target)) {
    throw fail('invalid_request', `${toolName} needs a target object, e.g. { "x": 640, "y": 360 }`);
  }
  if (target.type === 'element') {
    throw fail('element_unavailable', `${toolName}: element targets are not available on this platform; use {x, y} from the latest screenshot`);
  }
  if (target.type !== undefined && target.type !== 'coordinate') {
    throw fail('invalid_request', `${toolName}: unsupported target type ${String(target.type)}`);
  }
  const x = Number(target.x);
  const y = Number(target.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw fail('invalid_request', `${toolName} coordinate target needs numeric x/y`);
  }
  return { x: Math.trunc(x), y: Math.trunc(y) };
}

function pickTargetWindow(rects) {
  let best = null;
  let bestArea = 0;
  for (const rect of Array.isArray(rects) ? rects : []) {
    if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)) continue;
    if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height)) continue;
    const area = rect.width * rect.height;
    if (area > bestArea) {
      bestArea = area;
      best = rect;
    }
  }
  return best;
}

function pseudoApp() {
  return { name: 'HarmonyOS Desktop', bundle_id: 'ohos.desktop', running: true, display_id: 0 };
}

function resolveAppRef(args) {
  const direct = args.app_ref ?? args.app ?? args.app_id ?? args.target_app;
  let raw;
  if (typeof direct === 'string' && direct.trim() !== '') {
    raw = { bundle_id: direct.trim() };
  } else if (isPlainObject(direct)) {
    const bundleId = typeof direct.bundle_id === 'string' && direct.bundle_id.trim() !== '' ? direct.bundle_id.trim() : undefined;
    const name = typeof direct.name === 'string' && direct.name.trim() !== '' ? direct.name.trim() : undefined;
    if (bundleId !== undefined || name !== undefined) raw = { bundle_id: bundleId, name };
  }
  if (raw === undefined && typeof args.bundle_id === 'string' && args.bundle_id.trim() !== '') {
    raw = { bundle_id: args.bundle_id.trim() };
  }
  if (raw === undefined) return undefined;
  const bundleId = raw.bundle_id ?? APP_ALIASES.get(String(raw.name ?? '').trim().toLowerCase());
  if (!bundleId) {
    throw fail('invalid_request',
      `app "${raw.name ?? ''}" has no bundle alias on this platform; use one of `
      + `${CURATED_APPS.map((app) => app.bundle_id).join(', ')}, or pass a bundle_id explicitly`);
  }
  const ability = CURATED_APPS.find((app) => app.bundle_id === bundleId)?.ability;
  return {
    bundle_id: bundleId,
    name: raw.name ?? bundleId,
    ...(ability ? { ability } : {}),
  };
}

function matchBundlePattern(bundleId, pattern) {
  if (typeof pattern !== 'string' || pattern.length === 0) return false;
  if (pattern.endsWith('*')) return bundleId.startsWith(pattern.slice(0, -1));
  return bundleId === pattern;
}

/** P0-5：返回命中的高风险类别名（banking/payment/password_manager…），未命中返回空字符串。 */
function sensitiveCategoryOf(bundleId, settings) {
  if (typeof bundleId !== 'string' || bundleId.length === 0) return '';
  const categories = settings?.policy?.sensitiveCategories;
  if (!isPlainObject(categories)) return '';
  for (const name of Object.keys(categories)) {
    const patterns = categories[name];
    if (!Array.isArray(patterns)) continue;
    for (const pattern of patterns) {
      if (matchBundlePattern(bundleId, pattern)) return name;
    }
  }
  return '';
}

function isDeniedBundle(bundleId, settings) {
  if (typeof bundleId !== 'string' || bundleId.length === 0) return false;
  // DSHM 自身（beta/release/generic）一律拒绝，防自我循环。
  if (bundleId.startsWith('com.dshm.')) return true;
  const deny = settings?.policy?.denyBundles ?? [];
  for (const pattern of deny) {
    if (pattern.endsWith('*')) {
      if (bundleId.startsWith(pattern.slice(0, -1))) return true;
    } else if (bundleId === pattern) {
      return true;
    }
  }
  return false;
}

function assertAllowedBundles(appRef, settings, toolName) {
  if (!appRef || appRef.bundle_id === 'ohos.desktop') return;
  if (isDeniedBundle(appRef.bundle_id, settings)) {
    throw fail('policy_denied',
      `${toolName}: 拒绝操作受保护/敏感的包名 ${appRef.bundle_id}（DSHM 自身或 policy.denyBundles 命中）；请交还用户手动操作`,
      false);
  }
  if (settings?.policy?.sensitiveFailClosed !== false) {
    const category = sensitiveCategoryOf(appRef.bundle_id, settings);
    if (category.length > 0) {
      throw fail('sensitive_app',
        `${toolName}: ${appRef.bundle_id} 属于高风险类别「${category}」，电脑控制默认不做自动化；`
          + '请让用户手动完成，或由用户在设置中关闭 policy.sensitiveFailClosed 后再试',
        false);
    }
  }
}

/**
 * 注册电脑控制宿主模块：HTTP 路由 + 文件桥客户端 + 工具执行。
 * @param ctx cordis 宿主上下文（需要 webServer）
 * @param options {{ home: string, diag?: (line: string) => void }}
 */
function registerComputerControl(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' && opts.home.length > 0 ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') {
    diag('电脑控制：ctx.webServer 不可用，跳过注册');
    return null;
  }
  if (home.length === 0) {
    diag('电脑控制：home 为空，跳过注册');
    return null;
  }
  const bridgeDir = bridgeDirFor(home);
  const readHostToken = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(home, 'host-ready.json'), 'utf8'));
      return parsed && typeof parsed.token === 'string' ? parsed.token : '';
    } catch { return ''; }
  };
  const requestToken = (request) => {
    const header = request.headers && typeof request.headers['x-dshm-token'] === 'string'
      ? request.headers['x-dshm-token'] : '';
    if (header.length > 0) return header;
    try {
      return new URL(request.url || '/', 'http://localhost').searchParams.get('token') || '';
    } catch { return ''; }
  };
  const hostTokenOk = (request) => {
    const expected = readHostToken();
    const provided = requestToken(request);
    if (expected.length === 0 || provided.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    return diff === 0;
  };
  const settingsFile = path.join(home, BRIDGE_DIR_NAME, 'settings.json');
  const auditFile = path.join(home, BRIDGE_DIR_NAME, 'audit.jsonl');
  const deviceForm = String(process.env.DSHM_DEVICE_FORM || '').trim().toLowerCase();
  const entryModule = String(process.env.DSHM_ENTRY_MODULE || '').trim().toLowerCase();
  const pcMode = String(process.env.DSHM_PC_MODE || '').trim() === '1';
  /*
   * 2026-12-20：双形态平板 PC 模式下 deviceForm 可能仍为 tablet（系统原始 deviceType），
   * 但窗口已是桌面形态；允许 (desktop 或 pcMode) + entry 安装包启用 CUA。
   * 仍要求 entry 安装包：tablet 包没有 :cua ability / CONTROL_DEVICE 权限，不能伪装支持。
   */
  const supported = (deviceForm === 'desktop' || pcMode) && entryModule === 'entry';
  const unsupportedReason = supported ? ''
    : (entryModule !== 'entry' ? 'wrong_package' : 'not_pc_mode');

  let settingsCache = null;
  let settingsMtime = -1;
  function loadSettings() {
    let mtime = 0;
    try {
      mtime = fs.statSync(settingsFile).mtimeMs;
    } catch { /* 首次运行 */ }
    if (settingsCache !== null && mtime === settingsMtime) return settingsCache;
    const raw = readJsonFile(settingsFile);
    settingsCache = normalizeSettings(raw);
    settingsMtime = mtime;
    if (raw === null) {
      try {
        writeJsonAtomic(settingsFile, settingsCache);
        settingsMtime = fs.statSync(settingsFile).mtimeMs;
      } catch (error) {
        diag('电脑控制：写默认配置失败 ' + String(error?.message ?? error));
      }
    }
    return settingsCache;
  }
  function saveSettings(next) {
    settingsCache = normalizeSettings(next);
    writeJsonAtomic(settingsFile, settingsCache);
    settingsMtime = fs.statSync(settingsFile).mtimeMs;
    return settingsCache;
  }

  const state = {
    recordingActive: false,
    lastActivityAt: 0,
    idleTimer: null,
    lastWakeWriteAt: 0,
    lastNotice: '',
    lastError: '',
    shot: null, // { width, height, display_width, display_height, seq, captured_at, path }
    lastShotPath: '',
    nextShotSeq: 0,
    lastApp: null,
  };
  const progressGuard = createCuaProgressGuard(opts.progressGuard || {});
  const actionGuard = createCuaActionGuard(opts.actionGuard || {});
  const commandCache = createCommandCache(opts.commandCache || {});
  const memoryStore = createControlMemoryStore(path.join(home, 'computer-control-memory.json'));

  function bridgeExists() {
    try {
      return fs.statSync(bridgeDir).isDirectory();
    } catch {
      return false;
    }
  }
  function ensureBridgeDir() {
    fs.mkdirSync(bridgeDir, { recursive: true });
  }
  function readToken() {
    const parsed = readJsonFile(path.join(bridgeDir, TOKEN_FILE));
    return parsed && typeof parsed.token === 'string' && parsed.token.length > 0 ? parsed.token : '';
  }
  function readStatus() {
    const parsed = readJsonFile(path.join(bridgeDir, STATUS_FILE));
    return isPlainObject(parsed) ? parsed : null;
  }
  function readPermissionProbe() {
    const parsed = readJsonFile(path.join(bridgeDir, PERMISSION_PROBE_FILE));
    if (!isPlainObject(parsed) || !isPlainObject(parsed.permissions)) return null;
    const updatedAt = Number(parsed.updatedAt) || 0;
    if (!Number.isFinite(updatedAt) || updatedAt <= 0 || Date.now() - updatedAt > PERMISSION_PROBE_STALE_MS) {
      return null;
    }
    return {
      controlDevice: parsed.permissions.controlDevice === true,
      screenCapture: parsed.permissions.screenCapture === true,
      allowUseBm: parsed.permissions.allowUseBm === true,
      localDebugOtherApps: parsed.permissions.localDebugOtherApps === true,
      updatedAt,
    };
  }
  function writeStartRequest() {
    ensureBridgeDir();
    const target = path.join(bridgeDir, START_REQUEST_FILE);
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify({ requestedAt: Date.now() })}\n`, 'utf8');
    fs.renameSync(tmp, target);
    state.lastWakeWriteAt = Date.now();
  }
  function writePermissionRequest(permission) {
    ensureBridgeDir();
    const target = path.join(bridgeDir, PERMISSION_REQUEST_FILE);
    const tmp = `${target}.${process.pid}.tmp`;
    const kind = permission === 'control' || permission === 'screen' ? permission : '';
    fs.writeFileSync(tmp, `${JSON.stringify({ requestedAt: Date.now(), ...(kind ? { permission: kind } : {}) })}\n`, 'utf8');
    fs.renameSync(tmp, target);
  }
  /**
   * 读取真正存活的 helper token：:cua 正常退出会写 bridgeAlive=false（token/status 可能因进程
   * dispose 顺序残留）；此时不能拿旧 token 直接发命令，否则会白等 30s 超时，必须重新 start.request。
   */
  function aliveToken() {
    const token = readToken();
    if (token.length === 0) return '';
    const status = readStatus();
    if (status !== null && status.bridgeAlive === false) return '';
    return token;
  }
  async function waitForToken(timeoutMs) {
    let token = aliveToken();
    if (token.length > 0) return token;
    if (supported) {
      try { writeStartRequest(); } catch (error) { diag('电脑控制：写 start.request 失败 ' + String(error?.message ?? error)); }
    }
    const deadline = Date.now() + timeoutMs;
    let retried = false;
    while (Date.now() < deadline) {
      await sleep(50);
      token = aliveToken();
      if (token.length > 0) return token;
      if (!retried && Date.now() > deadline - timeoutMs + 1500 && supported) {
        retried = true;
        try { writeStartRequest(); } catch { /* 忽略重发失败 */ }
      }
    }
    throw fail('helper_unavailable',
      '电脑控制执行端（:cua）未启动：请确认应用在前台且已授予「辅助操作」「截屏」权限；可重启应用后重试');
  }
  async function callBridge(type, args, timeoutMs) {
    const token = await waitForToken(Math.min(timeoutMs, loadSettings().timeouts.bridgeMs));
    const id = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const cmdPath = path.join(bridgeDir, `${CMD_PREFIX}${id}.json`);
    const tmpPath = `${cmdPath}.tmp`;
    const ackPath = path.join(bridgeDir, `${ACK_PREFIX}${id}.json`);
    const payload = { id, token, type, args: args ?? {} };
    ensureBridgeDir();
    fs.writeFileSync(tmpPath, `${JSON.stringify(payload)}\n`, 'utf8');
    fs.renameSync(tmpPath, cmdPath);
    const deadline = Date.now() + timeoutMs;
    try {
      while (Date.now() < deadline) {
        const ack = readJsonFile(ackPath);
        if (ack && ack.id === id) {
          if (ack.ok === true) return ack.data ?? {};
          const code = typeof ack.error?.code === 'string' && ack.error.code.length > 0 ? ack.error.code : 'internal';
          const message = typeof ack.error?.message === 'string' ? ack.error.message : '电脑控制执行端返回失败';
          throw fail(mapHelperCode(code), message, false);
        }
        await sleep(POLL_MS);
      }
      throw fail('timeout', `电脑控制执行端在 ${timeoutMs}ms 内未应答（命令类型 ${type}）；请重新观察后再决定，不要盲目重试`, true);
    } finally {
      try { fs.rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
      try { fs.rmSync(cmdPath, { force: true }); } catch { /* ignore */ }
      try { fs.rmSync(ackPath, { force: true }); } catch { /* ignore */ }
    }
  }
  function mapHelperCode(code) {
    if (code === 'not_authorized') return 'permission_needed';
    if (code === 'unavailable') return 'action_unavailable';
    if (code === 'invalid_request') return 'invalid_request';
    if (code === 'helper_unavailable') return 'helper_unavailable';
    return code;
  }

  function statusSnapshot(extra) {
    const status = readStatus();
    const probe = readPermissionProbe();
    const tokenAlive = readToken().length > 0;
    const current = loadSettings();
    // 权限优先取主进程探针 permission-probe.json：:cua 空闲退出后 status.json 会清掉，
    // 不能因为执行端没在运行就把已授予的系统权限显示成「去开启」。
    const source = probe !== null
      ? probe
      : (status && isPlainObject(status.permissions) ? status.permissions : null);
    const permissions = {
      controlDevice: source !== null && source.controlDevice === true,
      screenCapture: source !== null && source.screenCapture === true,
      allowUseBm: source !== null && source.allowUseBm === true,
      localDebugOtherApps: source !== null && source.localDebugOtherApps === true,
    };
    const granted = permissions.controlDevice && permissions.screenCapture;
    const permission = source !== null
      ? (granted ? 'granted' : 'needs-grant')
      : (status && typeof status.permission === 'string' ? status.permission : 'unknown');
    const devGranted = permissions.allowUseBm && permissions.localDebugOtherApps;
    const devPermission = source !== null ? (devGranted ? 'granted' : 'needs-grant') : 'unknown';
    return {
      ok: true,
      supported,
      unsupportedReason,
      deviceForm,
      entryModule,
      pcMode,
      toolsRegistered: !!(globalThis.__DSHM_CUA_TOOLS__ && Number(globalThis.__DSHM_CUA_TOOLS__.count) > 0),
      toolsForm: globalThis.__DSHM_CUA_TOOLS__ ? String(globalThis.__DSHM_CUA_TOOLS__.form || '') : '',
      enabled: current.enabled,
      bridgeAlive: tokenAlive && (status === null || status.bridgeAlive !== false),
      apiAvailable: status ? status.apiAvailable === true : false,
      permission,
      permissions,
      devPermission,
      capture: typeof status?.capture === 'string' ? status.capture : 'unsupported',
      recording: state.recordingActive,
      guard: progressGuard.snapshot(),
      notice: extra?.notice ?? '',
      lastError: state.lastError,
      updatedAt: Number(status?.updatedAt) || 0,
    };
  }

  function audit(entry) {
    try {
      fs.mkdirSync(path.dirname(auditFile), { recursive: true });
      const line = `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`;
      fs.appendFileSync(auditFile, line, { mode: 0o600 });
      try {
        if (fs.statSync(auditFile).size > 512 * 1024) {
          const lines = fs.readFileSync(auditFile, 'utf8').trim().split('\n');
          fs.writeFileSync(auditFile, `${lines.slice(-500).join('\n')}\n`, { mode: 0o600 });
        }
      } catch { /* 轮转失败不影响 */ }
    } catch (error) {
      diag('电脑控制：审计写入失败 ' + String(error?.message ?? error));
    }
  }

  /* P2-1：只读操作日志（审计同源，只有工具名/结果/耗时/bundle，不含文本或截图）。 */
  function readAuditTail(limit) {
    try {
      const text = fs.readFileSync(auditFile, 'utf8').trim();
      if (text.length === 0) return [];
      const lines = text.split('\n').slice(-limit);
      const entries = [];
      for (const line of lines) {
        try {
          const entry = JSON.parse(line);
          entries.push({
            at: typeof entry.at === 'string' ? entry.at : '',
            tool: typeof entry.tool === 'string' ? entry.tool : '',
            ok: entry.ok === true,
            ...(typeof entry.code === 'string' ? { code: entry.code } : {}),
            ...(typeof entry.ms === 'number' ? { ms: entry.ms } : {}),
            ...(typeof entry.command_id === 'string' && entry.command_id.length > 0 ? { command_id: entry.command_id } : {}),
            ...(typeof entry.bundle === 'string' && entry.bundle.length > 0 ? { bundle: entry.bundle } : {}),
          });
        } catch { /* 忽略损坏行 */ }
      }
      return entries;
    } catch { return []; }
  }

  function clearIdleTimer() {    if (state.idleTimer !== null) {
      clearTimeout(state.idleTimer);
      state.idleTimer = null;
    }
  }
  function clearShotState() {
    state.shot = null;
    state.lastShotPath = '';
  }

  function scheduleIdleShutdown() {
    clearIdleTimer();
    state.lastActivityAt = Date.now();
    if (!supported) return;
    state.idleTimer = setTimeout(() => {
      state.idleTimer = null;
      if (state.recordingActive) return;
      if (Date.now() - state.lastActivityAt < IDLE_SHUTDOWN_MS - 1000) return;
      void stopHelper(true);
    }, IDLE_SHUTDOWN_MS);
    if (typeof state.idleTimer.unref === 'function') state.idleTimer.unref();
  }
  async function stopHelper(silent) {
    state.recordingActive = false;
    clearIdleTimer();
    actionGuard.reset();
    commandCache.clear();
    clearShotState();
    if (readToken().length === 0) {
      if (!silent) diag('电脑控制：执行端未运行，无需停止');
      return { stopped: true, running: false };
    }
    try {
      await callBridge('exec', { ops: [{ op: 'reset' }] }, 3000);
    } catch { /* 执行端可能已退出 */ }
    try {
      await callBridge('shutdown', {}, 3000);
      return { stopped: true, running: false };
    } catch (error) {
      // 执行端无应答时尽力清理遗留桥文件，避免 UI 一直显示 bridgeAlive。
      try {
        fs.rmSync(path.join(bridgeDir, TOKEN_FILE), { force: true });
        fs.rmSync(path.join(bridgeDir, STATUS_FILE), { force: true });
      } catch { /* ignore */ }
      if (!silent) diag('电脑控制：停止执行端无应答 ' + String(error?.message ?? error));
      return { stopped: true, running: false };
    }
  }

  async function ensureReady(settings, timeouts) {
    if (!settings.enabled) {
      throw fail('permission_needed',
        '电脑控制未开启：请先在「鸿蒙特性设置 → 电脑控制」打开开关，并在系统设置中授予「辅助操作」「截屏」两项权限');
    }
    if (aliveToken().length === 0) {
      try {
        await waitForToken(timeouts.bridgeMs);
      } catch (error) {
        throw fail('helper_unavailable', error?.message ?? String(error));
      }
    }
    let status = readStatus();
    if (status === null) {
      for (let i = 0; i < 20 && status === null; i += 1) {
        await sleep(100);
        status = readStatus();
      }
    }
    if (status === null) {
      throw fail('helper_unavailable', '电脑控制执行端未写出状态文件（:cua 可能启动失败）；请重启应用后重试');
    }
    if (status.permission !== 'granted') {
      // 权限被系统撤销：已开启状态自动关闭并落盘（不自动重开，需用户再次手动开启）。
      settings.enabled = false;
      try { saveSettings(settings); } catch { /* ignore */ }
      state.lastNotice = 'permissions_revoked';
      throw fail('permission_needed',
        '电脑控制权限未就绪：请到「鸿蒙特性设置 → 电脑控制」点「去开启权限」，在系统设置授予/开启「辅助操作」与「截屏」后重新打开开关');
    }
  }

  function prepareOps(ops, coordSpace) {
    if (!Array.isArray(ops)) throw fail('invalid_request', 'ops must be an array');
    if (ops.length > MAX_OPS_PER_COMMAND) {
      throw fail('invalid_request', `op list exceeds ${MAX_OPS_PER_COMMAND} entries`);
    }
    const space = coordSpace === 'display' ? 'display' : 'image';
    const shot = state.shot;
    if (space === 'image' && (shot === null || !(shot.width > 0) || !(shot.height > 0))) {
      throw fail('invalid_request', '还没有可用截图：请先调用 computer_get_state({include_screenshot:true}) 获取当前界面与坐标');
    }
    const out = [];
    for (const raw of ops) {
      if (!isPlainObject(raw) || typeof raw.op !== 'string') throw fail('invalid_request', 'invalid op entry');
      const op = { ...raw };
      if (op.op === 'move') {
        let x = Number(op.x);
        let y = Number(op.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw fail('invalid_request', 'move op needs numeric x/y');
        x = Math.trunc(x);
        y = Math.trunc(y);
        if (space === 'image') {
          if (x < 0 || y < 0 || x >= shot.width || y >= shot.height) {
            throw fail('invalid_request', `coordinate (${x},${y}) out of screenshot bounds ${shot.width}x${shot.height}`);
          }
          const sx = shot.display_width / shot.width;
          const sy = shot.display_height / shot.height;
          x = Math.round(x * sx);
          y = Math.round(y * sy);
        } else if (shot !== null && shot.display_width > 0 && shot.display_height > 0) {
          if (x < 0 || y < 0 || x >= shot.display_width || y >= shot.display_height) {
            throw fail('invalid_request', `coordinate (${x},${y}) out of display bounds ${shot.display_width}x${shot.display_height}`);
          }
        }
        op.x = x;
        op.y = y;
      }
      out.push(op);
    }
    return out;
  }

  /**
   * P1-6：实时视觉已提交的最新帧若足够新，直接复用为本次观察截图（写入 shots 并分配新的 CUA shot_seq），
   * 避免再走一次 :cua 截屏。实时视觉未开启/暂停/无已提交帧或超过共享鲜度时返回 null，回退正常截图。
   */
  function adoptLiveFrame(settings) {
    if (typeof opts.liveFrameProvider !== 'function') return null;
    let frame = null;
    try { frame = opts.liveFrameProvider(); } catch { return null; }
    if (!isPlainObject(frame) || typeof frame.data !== 'string' || frame.data.length === 0) return null;
    const capturedAt = Number(frame.captured_at) || Number(frame.capturedAt) || 0;
    const now = Date.now();
    const age = now - capturedAt;
    const maxAge = Math.min(settings.observe.shotMaxAgeMs, 5000);
    if (!(capturedAt > 0) || age < 0 || age > maxAge) return null;
    const width = Math.round(Number(frame.width) || 0);
    const height = Math.round(Number(frame.height) || 0);
    const displayWidth = Math.round(Number(frame.display_width) || 0);
    const displayHeight = Math.round(Number(frame.display_height) || 0);
    if (!(width > 0) || !(height > 0) || !(displayWidth > 0) || !(displayHeight > 0)) return null;
    let data;
    try { data = Buffer.from(frame.data, 'base64'); } catch { return null; }
    if (data.length === 0) return null;
    const shotsDir = path.join(bridgeDir, 'shots');
    const file = path.join(shotsDir, `live-${now}-${Number(frame.frameId) || 0}.jpg`);
    try {
      fs.mkdirSync(shotsDir, { recursive: true });
      fs.writeFileSync(file, data);
    } catch { return null; }
    state.nextShotSeq += 1;
    const shotSeq = state.nextShotSeq;
    state.shot = {
      width,
      height,
      display_width: displayWidth,
      display_height: displayHeight,
      seq: shotSeq,
      captured_at: capturedAt,
      path: file,
    };
    state.lastShotPath = file;
    return {
      id: `live-${Number(frame.frameId) || shotSeq}`,
      ok: true,
      path: file,
      bytes: data.length,
      width,
      height,
      display_width: displayWidth,
      display_height: displayHeight,
      shot_seq: shotSeq,
      captured_at: capturedAt,
      mime_type: typeof frame.mediaType === 'string' && frame.mediaType.length > 0 ? frame.mediaType : 'image/jpeg',
      provider: 'live-vision',
      live_frame_id: Number(frame.frameId) || 0,
    };
  }

  async function captureScreenshot(settings, timeoutMs, format = 'jpeg') {
    const shot = await callBridge('screenshot', { displayId: 0, ...(format === 'png' ? { format: 'png' } : {}) }, timeoutMs);
    const file = typeof shot?.path === 'string' ? shot.path : '';
    if (file === '') throw fail('screenshot_unavailable', 'screenshot: bridge returned no path');
    let bytes = 0;
    try {
      bytes = fs.statSync(file).size;
    } catch {
      throw fail('screenshot_unavailable', 'screenshot: output file not found');
    }
    if (bytes === 0) throw fail('screenshot_unavailable', 'screenshot produced an empty file');
    const width = Number(shot.width) || 0;
    const height = Number(shot.height) || 0;
    const displayWidth = Number(shot.display_width) || width;
    const displayHeight = Number(shot.display_height) || height;
    let shotSeq = 0;
    let capturedAt = Date.now();
    if (width > 0 && height > 0) {
      state.nextShotSeq += 1;
      shotSeq = state.nextShotSeq;
      capturedAt = Date.now();
      state.shot = {
        width,
        height,
        display_width: displayWidth,
        display_height: displayHeight,
        seq: shotSeq,
        captured_at: capturedAt,
        path: file,
      };
      state.lastShotPath = file;
    }
    return {
      id: `arkts-${Date.now()}`,
      ok: true,
      path: file,
      bytes,
      width,
      height,
      display_width: displayWidth,
      display_height: displayHeight,
      shot_seq: shotSeq,
      captured_at: capturedAt,
      mime_type: typeof shot.mime_type === 'string' && shot.mime_type.length > 0
        ? shot.mime_type
        : (format === 'png' ? 'image/png' : 'image/jpeg'),
      provider: typeof shot.provider === 'string' ? shot.provider : 'arkts-screenshot',
    };
  }

  /** P0-3：按配置与最新截图算出内容区 ROI（image 坐标）；无法确定时返回 null（整屏）。 */
  function digestRegionFor(settings, override) {
    const shot = state.shot;
    if (shot === null || !(shot.width > 0) || !(shot.height > 0)) return null;
    const base = settings && settings.observe && isPlainObject(settings.observe.digestIgnore)
      ? settings.observe.digestIgnore : {};
    const cfg = { ...DIGEST_IGNORE_DEFAULTS, ...base, ...(isPlainObject(override) ? override : {}) };
    const ratio = (value) => {
      const num = Number(value);
      if (!Number.isFinite(num)) return 0;
      return Math.min(0.4, Math.max(0, num));
    };
    const left = Math.floor(shot.width * ratio(cfg.left));
    const right = shot.width - Math.floor(shot.width * ratio(cfg.right));
    const top = Math.floor(shot.height * ratio(cfg.top));
    const bottom = shot.height - Math.floor(shot.height * ratio(cfg.bottom));
    if (right - left < 2 || bottom - top < 2) return null;
    return { x: left, y: top, width: right - left, height: bottom - top };
  }

  async function screenDigestOnce(timeouts, region) {
    const args = region ? { region } : {};
    const result = await callBridge('screen_digest', args, Math.min(timeouts.commandMs || 30000, 5000));
    const hash = typeof result?.hash === 'string' ? result.hash : '';
    if (hash.length === 0) throw fail('screenshot_unavailable', 'screen_digest 未返回有效 hash');
    return {
      hash,
      width: Number(result?.width) || 0,
      height: Number(result?.height) || 0,
      bytes: Number(result?.bytes) || 0,
      region: region || null,
    };
  }

  async function verifyScreenChange(baseline, args, timeouts) {
    const timeoutMs = clampNumber(args?.verify_timeout_ms, VERIFY_TIMEOUT_MIN_MS, VERIFY_TIMEOUT_MAX_MS, VERIFY_TIMEOUT_DEFAULT_MS);
    const region = baseline && baseline.region
      ? baseline.region
      : digestRegionFor(loadSettings(), args && args.digest_ignore);
    const started = Date.now();
    let changed = false;
    let stable = false;
    let lastHash = baseline.hash;
    let stableSince = 0;
    let polls = 0;
    let last = null;
    let lastError = '';
    let intervalMs = VERIFY_INTERVAL_MS;
    while (Date.now() - started < timeoutMs) {
      await sleep(Math.min(intervalMs, Math.max(1, timeoutMs - (Date.now() - started))));
      polls += 1;
      try {
        last = await screenDigestOnce(timeouts, region);
      } catch (error) {
        lastError = String(error?.message ?? error).slice(0, 120);
        continue;
      }
      if (last.hash !== baseline.hash) {
        intervalMs = VERIFY_INTERVAL_MS;
        if (!changed) {
          changed = true;
          lastHash = last.hash;
          stableSince = Date.now();
        } else if (last.hash === lastHash) {
          if (Date.now() - stableSince >= VERIFY_STABLE_MS) {
            stable = true;
            break;
          }
        } else {
          lastHash = last.hash;
          stableSince = Date.now();
        }
      } else {
        intervalMs = Math.min(VERIFY_INTERVAL_MAX_MS, Math.max(VERIFY_INTERVAL_MS, Math.ceil(intervalMs * 1.35)));
        if (changed) {
          changed = false;
          stableSince = 0;
        }
      }
    }
    const waitMs = Date.now() - started;
    const receipt = {
      requested: true,
      changed,
      stable,
      timed_out: !changed || !stable,
      polls,
      wait_ms: waitMs,
      reason: !changed ? 'timeout_no_change' : (stable ? 'changed_and_stable' : 'changed_not_stable'),
    };
    if (last && last.width > 0 && last.height > 0) {
      receipt.width = last.width;
      receipt.height = last.height;
    }
    if (region) receipt.region = region;
    if (lastError.length > 0) receipt.last_error = lastError;
    return receipt;
  }

  /** 执行 op 列表；verify_change=true 时在派发前后取像素摘要并等待画面变化稳定。 */
  async function execOpsWithVerify(ops, args, coordSpace, timeouts) {
    /* P0-1：动作必须绑定足够新鲜的最新截图（显式 shot_seq 时还须是当前截图）。 */
    const fresh = checkShotFreshness(state.shot, args, loadSettings(), Date.now());
    const prepared = prepareOps(ops, coordSpace);
    const wantVerify = args?.verify_change === true || args?.verify === true;
    let baseline = null;
    if (wantVerify) {
      try {
        baseline = await screenDigestOnce(timeouts, digestRegionFor(loadSettings(), args && args.digest_ignore));
      } catch {
        baseline = null;
      }
    }
    await callBridge('exec', { ops: prepared }, timeouts.actionMs);
    if (!wantVerify) return { action_sent: true, shot_seq: fresh.shot_seq };
    if (baseline === null) {
      return { action_sent: true, shot_seq: fresh.shot_seq, verification: { requested: true, skipped: true, reason: 'baseline_unavailable' } };
    }
    return { action_sent: true, shot_seq: fresh.shot_seq, verification: await verifyScreenChange(baseline, args, timeouts) };
  }

  /* P1-3：批量动作的单步参数白名单——不复制任意字段，也不透传 executeTool 之外的键。 */
  const ACTION_STEP_FIELDS = {
    click: ['target', 'mouse_button', 'click_count', 'modifiers', 'hold_ms', 'verify_change', 'verify_timeout_ms', 'digest_ignore'],
    drag: ['from_target', 'from', 'to', 'to_target', 'modifiers', 'mouse_button', 'steps', 'duration_ms', 'verify_change', 'verify_timeout_ms', 'digest_ignore'],
    scroll: ['target', 'scroll_direction', 'scroll_amount', 'delta_lines_x', 'delta_lines_y', 'verify_change', 'verify_timeout_ms', 'digest_ignore'],
    type: ['text', 'target', 'strategy', 'verify_change', 'verify_timeout_ms', 'digest_ignore'],
    paste: ['text', 'verify_change', 'verify_timeout_ms', 'digest_ignore'],
    key: ['text', 'repeat', 'hold_seconds', 'verify_change', 'verify_timeout_ms', 'digest_ignore'],
    wait: ['timeout_ms', 'digest_ignore'],
  };
  const ACTION_STEP_TOOLS = {
    click: 'computer_click',
    drag: 'computer_drag',
    scroll: 'computer_scroll',
    type: 'computer_type',
    paste: 'computer_paste',
    key: 'computer_key',
    wait: 'computer_wait',
  };
  function actionStepArgsOf(kind, step) {
    const fields = ACTION_STEP_FIELDS[kind];
    const out = {};
    for (const field of fields) {
      if (step[field] !== undefined) out[field] = step[field];
    }
    return out;
  }

  async function executeTool(toolName, argsInput) {
    if (!TOOL_NAME_SET.has(toolName)) {
      throw fail('invalid_request', `unknown Computer Use tool: ${toolName}`);
    }
    const rawArgs = argsInput === undefined || argsInput === null ? {} : argsInput;
    if (!isPlainObject(rawArgs)) throw fail('invalid_request', 'arguments must be an object');
    const args = rawArgs;
    /*
     * 2026-12-25 实时视觉敏感护栏：每次真正的 CUA 工具调用（含 computer_actions
     * 内部的递归单步）都把工具名/参数交给宿主观察者；回调异常不得影响 CUA 主流程。
     */
    try {
      if (typeof opts.onToolCall === 'function') opts.onToolCall(toolName, args);
    } catch (hookError) {
      diag(`电脑控制：工具观察回调异常 ${String(hookError?.message ?? hookError).slice(0, 120)}`);
    }
    const settings = loadSettings();
    const timeouts = settings.timeouts;
    const started = Date.now();
    let auditBundle = '';
    try {
      // —— 无副作用/状态类工具：不要求 enabled；只读主进程权限探针，不拉起 :cua ——
      if (toolName === 'computer_request_access') {
        const snap = statusSnapshot();
        scheduleIdleShutdown();
        return {
          accessibility: snap.permissions.controlDevice ? 'granted' : 'denied',
          screen_recording: snap.permissions.screenCapture ? 'granted' : 'denied',
          bridge_alive: snap.bridgeAlive,
          api_available: snap.apiAvailable,
          enabled: snap.enabled,
          permission: snap.permission,
          permissions: snap.permissions,
          supported: snap.supported,
          note: '电脑控制默认关闭；需用户在「鸿蒙特性设置 → 电脑控制」打开开关并授予本机「辅助操作」与「截屏」两项系统权限；本平台无无障碍树，观察靠截图、动作按坐标。',
        };
      }
      if (toolName === 'computer_stop') {
        actionGuard.reset();
        commandCache.clear();
        clearShotState();
        const result = await stopHelper(false);
        return { ...result, note: '已清理输入状态并停止 :cua 进程' };
      }
      if (toolName === 'computer_journal') {
        const limit = clampNumber(args.limit, 1, 50, 20);
        const entries = readAuditTail(limit);
        scheduleIdleShutdown();
        return {
          entries,
          note: '只读操作日志（最近若干条）：只有工具名/结果/耗时/目标 bundle，不含输入文本或截图内容；不能据此重放输入。',
        };
      }
      if (toolName === 'computer_perform_action') {        throw fail('action_unavailable',
          'perform_action 需要无障碍元素索引，本平台没有无障碍树；请改用 computer_get_state 截图后按坐标 computer_click');
      }
      if (toolName === 'computer_set_value') {
        throw fail('not_settable',
          'set_value 需要无障碍元素，本平台没有无障碍树；请用 computer_click 聚焦输入框后 computer_paste / computer_type');
      }
      if (toolName === 'computer_select_text') {
        throw fail('not_selectable',
          'select_text 需要无障碍元素，本平台没有无障碍树；请用 computer_drag 或键盘 computer_key 选择文本');
      }

      // —— 执行类工具：先过 enabled + 双权限门禁（必要时按需拉起 :cua 并等状态） ——
      await ensureReady(settings, timeouts);

      switch (toolName) {
        case 'computer_list_apps': {
          scheduleIdleShutdown();
          return {
            apps: [pseudoApp(), ...CURATED_APPS.map((app) => ({ ...app, running: false, display_id: 0 }))],
            note: '公开 SDK 不能枚举完整已安装应用：以上为已知候选（+ 虚拟桌面），不是完整列表；app_ref 也支持显示名别名，或直接传 bundle_id。',
          };
        }
        case 'computer_list_windows': {
          let layout;
          try {
            layout = await callBridge('window_layout', {}, timeouts.commandMs);
          } catch (error) {
            throw fail('window_layout_unavailable', `window_layout 不可用：${error?.message ?? error}`);
          }
          const rects = Array.isArray(layout?.windows) ? layout.windows : [];
          const target = pickTargetWindow(rects);
          scheduleIdleShutdown();
          return {
            windows: rects,
            target_window_rect: target,
            own_window_rect: layout?.ownWindowRect ?? null,
            ...(state.shot
              ? { display_width: state.shot.display_width, display_height: state.shot.display_height }
              : {}),
            note: '窗口信息只有矩形、没有身份/标题；坐标始终按整屏操作，target_window_rect 仅作诊断参考，不要减偏移。',
          };
        }
        case 'computer_get_state': {
          const includeScreenshot = args.include_screenshot === true;
          const appRef = resolveAppRef(args);
          if (appRef) {
            assertAllowedBundles(appRef, settings, toolName);
            auditBundle = appRef.bundle_id ?? '';
          }
          let app = pseudoApp();
          let launched;
          if (appRef && appRef.bundle_id !== 'ohos.desktop') {
            launched = await callBridge('launch', {
              bundleName: appRef.bundle_id,
              ...(appRef.ability ? { ability: appRef.ability } : {}),
            }, timeouts.commandMs);
            app = {
              name: appRef.name ?? appRef.bundle_id,
              bundle_id: appRef.bundle_id,
              running: true,
              display_id: 0,
            };
            await sleep(400);
          }
          let layout;
          if (args.skip_window_layout !== true) {
            try {
              layout = await callBridge('window_layout', {}, timeouts.commandMs);
            } catch { layout = undefined; }
          }
          const rects = Array.isArray(layout?.windows) ? layout.windows : [];
          const target = pickTargetWindow(rects);
          const payload = {
            app,
            state_id: `ohos-desktop-${Date.now()}`,
            ...(launched ? { launched } : {}),
            elements: [],
            window: target
              ? { window_id: 1, title: '', bounds: `[${target.left}, ${target.top}, ${target.width}, ${target.height}]`, display_id: 0 }
              : { window_id: 0, title: 'full display', bounds: 'full-display', display_id: 0 },
            tree: 'visual mode: 本平台没有无障碍树；用截图观察、按截图坐标操作',
            text: 'visual mode: 本平台没有无障碍树；用截图观察、按截图坐标操作',
            display: {
              display_id: 0,
              ...(state.shot
                ? { width: state.shot.display_width, height: state.shot.display_height }
                : {}),
            },
            windows: rects,
            target_window_rect: target,
            own_window_rect: layout?.ownWindowRect ?? null,
            coordinate_space: 'image',
            coordinate_scale: state.shot
              ? { x: state.shot.display_width / state.shot.width, y: state.shot.display_height / state.shot.height }
              : { x: 1, y: 1 },
            note: '坐标以最近一次截图（capture.width x capture.height）为准；运行时按 display/shot 比例还原到整屏物理像素；target_window_rect 仅作诊断提示，不要减偏移。',
          };
          if (includeScreenshot) {
            try {
              const shotFormat = args.screenshot_format === 'png' ? 'png' : 'jpeg';
              /* 仅 JPEG 观察才共享实时视觉帧；显式要求 PNG 时仍走 :cua 截图。 */
              let shot = shotFormat === 'jpeg' && args.reuse_live_frame !== false
                ? adoptLiveFrame(settings) : null;
              if (shot === null) shot = await captureScreenshot(settings, timeouts.commandMs, shotFormat);
              payload.capture = {
                provider: shot.provider,
                ...(shot.live_frame_id ? { live_frame_id: shot.live_frame_id } : {}),
                bytes: shot.bytes,
                width: shot.width,
                height: shot.height,
                display_width: shot.display_width,
                display_height: shot.display_height,
                mime_type: shot.mime_type,
              };
              payload.image = { mime_type: shot.mime_type, width: shot.width, height: shot.height };
              payload.screenshot_path = shot.path;
              payload.shot_seq = shot.shot_seq;
              payload.captured_at = shot.captured_at;
              payload.shot_max_age_ms = settings.observe.shotMaxAgeMs;
              payload.coordinate_scale = { x: shot.display_width / shot.width, y: shot.display_height / shot.height };
              payload.screenshot_hint =
                `截图已保存为沙箱 ${shotFormat === 'png' ? 'PNG' : 'JPEG'}；请调用 read_image 并传入 screenshot_path 查看当前界面（模型需支持图像输入）。`
                + '图片可能缩到 1280 宽；坐标从返回图片读取 0<=x<width、0<=y<height 并原样提交，运行时自动还原到显示像素。'
                + `动作可带 shot_seq=${shot.shot_seq} 绑定这张截图；截图超过 ${settings.observe.shotMaxAgeMs}ms 会被判 stale_frame，需重新截图。`;
            } catch (error) {
              payload.screenshot = `unavailable: ${error?.message ?? error}`;
              payload.screenshot_code = error?.code ?? 'screenshot_unavailable';
            }
          }
          state.lastApp = app;
          /* 新一次观察即视为"重新看屏"，清掉同目标重复动作的计数。 */
          if (includeScreenshot) actionGuard.reset();
          scheduleIdleShutdown();
          auditBundle = auditBundle || app?.bundle_id || '';
          return payload;
        }
        case 'computer_zoom': {
          const rx = Number(args.x);
          const ry = Number(args.y);
          const rw = Number(args.width);
          const rh = Number(args.height);
          if (![rx, ry, rw, rh].every(Number.isFinite) || rw <= 0 || rh <= 0) {
            throw fail('invalid_request', 'zoom needs finite x/y and positive width/height (image coords)');
          }
          const zoomFactor = clampNumber(args.zoom, ZOOM_MIN_FACTOR, ZOOM_MAX_FACTOR, ZOOM_DEFAULT_FACTOR);
          const shot = await captureScreenshot(settings, timeouts.commandMs, 'jpeg');
          if (rx < 0 || ry < 0 || rx >= shot.width || ry >= shot.height) {
            throw fail('invalid_request', `zoom rect starts outside latest screenshot (${shot.width}x${shot.height}); read the latest screenshot first`);
          }
          const left = Math.round(rx);
          const top = Math.round(ry);
          const cropWidth = Math.min(shot.width - left, Math.max(1, Math.round(rw)));
          const cropHeight = Math.min(shot.height - top, Math.max(1, Math.round(rh)));
          let raw;
          try {
            raw = await callBridge('crop_image', {
              imagePath: shot.path,
              x: left,
              y: top,
              width: cropWidth,
              height: cropHeight,
              zoom: zoomFactor,
            }, timeouts.commandMs);
          } catch (error) {
            if (error && error.code === 'permission_needed') throw error;
            throw fail('screenshot_unavailable', `局部放大不可用：${error?.message ?? error}`);
          }
          const zoomPath = typeof raw?.path === 'string' ? raw.path : '';
          if (zoomPath.length === 0) {
            throw fail('screenshot_unavailable', 'crop_image: bridge returned no path');
          }
          let zoomBytes = 0;
          try {
            zoomBytes = fs.statSync(zoomPath).size;
          } catch {
            throw fail('screenshot_unavailable', 'crop_image: output file not found');
          }
          if (zoomBytes === 0) throw fail('screenshot_unavailable', 'crop_image produced an empty file');
          const outWidth = Number(raw.width) || 0;
          const outHeight = Number(raw.height) || 0;
          const crop = {
            x: Number(raw.crop_x) || left,
            y: Number(raw.crop_y) || top,
            width: Number(raw.crop_width) || cropWidth,
            height: Number(raw.crop_height) || cropHeight,
          };
          const scale = Number(raw.scale) > 0
            ? Number(raw.scale)
            : Math.round((outWidth / Math.max(1, crop.width)) * 1000) / 1000;
          scheduleIdleShutdown();
          return {
            status: 'ok',
            screenshot_path: zoomPath,
            source_screenshot_path: shot.path,
            shot_seq: shot.shot_seq,
            captured_at: shot.captured_at,
            image: {
              width: outWidth,
              height: outHeight,
              mime_type: typeof raw.mime_type === 'string' ? raw.mime_type : 'image/jpeg',
              bytes: zoomBytes,
            },
            source_image: {
              width: shot.width,
              height: shot.height,
              display_width: shot.display_width,
              display_height: shot.display_height,
            },
            crop,
            scale,
            coordinate_space: 'image',
            mapping: {
              source_x: `${crop.x} + zoom_x / ${scale}`,
              source_y: `${crop.y} + zoom_y / ${scale}`,
            },
            note: '请用 read_image 读取 screenshot_path 查看放大的局部；写回 computer_click 等动作时必须换算回整屏截图 image 坐标：source_x = crop.x + zoom_x / scale，source_y = crop.y + zoom_y / scale。',
          };
        }
        case 'computer_wait': {
          const timeoutMs = clampNumber(args.timeout_ms, VERIFY_TIMEOUT_MIN_MS, WAIT_TIMEOUT_MAX_MS, WAIT_TIMEOUT_DEFAULT_MS);
          const waitDenied = actionGuard.check('wait');
          if (waitDenied !== null) throw fail(waitDenied.code, waitDenied.message);
          let baseline = null;
          try {
            baseline = await screenDigestOnce(timeouts, digestRegionFor(settings, args.digest_ignore));
          } catch (error) {
            if (error && error.code) throw error;
            throw fail('screenshot_unavailable', `等待画面变化前取基线失败：${error?.message ?? error}`);
          }
          const receipt = await verifyScreenChange(baseline, { verify_timeout_ms: timeoutMs }, timeouts);
          actionGuard.record('wait', receipt.changed === true);
          scheduleIdleShutdown();
          const status = receipt.changed && receipt.stable
            ? 'changed' : (receipt.changed ? 'changing' : 'unchanged');
          return {
            status,
            mode: 'change',
            ...receipt,
            note: receipt.changed && receipt.stable
              ? '画面已发生真实变化并稳定；请重新截图确认新界面后再继续。'
              : '等待期间画面未出现稳定变化；不要重复等待或盲目重复同一动作，先截图确认当前状态。',
          };
        }
        case 'computer_memory': {
          const op = typeof args.op === 'string' ? args.op.trim().toLowerCase() : '';
          const appRef = args.app_ref !== undefined ? resolveAppRef(args) : state.lastApp;
          const app = appRef || pseudoApp();
          if (app.bundle_id !== 'ohos.desktop') assertAllowedBundles(app, settings, toolName);
          if (op === 'list') {
            return { status: 'ok', app: app.bundle_id, entries: memoryStore.list(app.bundle_id) };
          }
          const label = typeof args.label === 'string' ? args.label.trim() : '';
          if (op === 'forget') {
            if (label.length === 0) throw fail('invalid_request', 'memory forget needs label');
            return { status: 'ok', app: app.bundle_id, removed: memoryStore.forget({ bundleId: app.bundle_id, label }) };
          }
          if (op === 'recall') {
            if (label.length === 0) throw fail('invalid_request', 'memory recall needs label');
            if (state.shot === null || !(state.shot.width > 0) || !(state.shot.height > 0)) {
              throw fail('screenshot_required', '请先调用 computer_get_state({include_screenshot:true}) 再 recall');
            }
            const result = memoryStore.recall({
              bundleId: app.bundle_id, label, width: state.shot.width, height: state.shot.height,
            });
            return {
              app: app.bundle_id,
              ...result,
              shot_seq: state.shot.seq,
              captured_at: state.shot.captured_at,
              note: result.status === 'ok'
                ? 'matches target 可以直接作为 computer_click 的 target；屏幕比例变化超过 15% 时不会盲用旧坐标。'
                : (result.status === 'mismatch' ? '屏幕比例已变化，旧坐标不可复用，请重新截图并用 OCR 定位。' : '没有对应的已验证控件记忆。'),
            };
          }
          if (op === 'remember') {
            if (args.verified !== true) {
              throw fail('verification_required', 'remember 必须传 verified:true（确认已看到实际效果后再保存）');
            }
            if (label.length === 0 || label.length > 120) {
              throw fail('invalid_request', 'memory remember needs label (1..120 chars)');
            }
            if (state.shot === null || !(state.shot.width > 0) || !(state.shot.height > 0)) {
              throw fail('screenshot_required', '请先调用 computer_get_state({include_screenshot:true}) 再 remember');
            }
            const rect = isPlainObject(args.rect) ? args.rect : null;
            if (rect === null) throw fail('invalid_request', 'memory remember needs rect {x,y,width,height}');
            const rx = Number(rect.x);
            const ry = Number(rect.y);
            const rw = Number(rect.width);
            const rh = Number(rect.height);
            if (![rx, ry, rw, rh].every(Number.isFinite) || rw < 2 || rh < 2) {
              throw fail('invalid_request', 'memory rect must have numeric x/y and positive width/height');
            }
            const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
            const left = clamp(Math.round(rx), 0, state.shot.width - 1);
            const top = clamp(Math.round(ry), 0, state.shot.height - 1);
            const right = clamp(Math.round(rx + rw), left + 1, state.shot.width);
            const bottom = clamp(Math.round(ry + rh), top + 1, state.shot.height);
            const relative = {
              x: Math.round((left / state.shot.width) * 10000) / 10000,
              y: Math.round((top / state.shot.height) * 10000) / 10000,
              width: Math.round(((right - left) / state.shot.width) * 10000) / 10000,
              height: Math.round(((bottom - top) / state.shot.height) * 10000) / 10000,
            };
            const entry = memoryStore.remember({
              bundleId: app.bundle_id, label, relative,
              aspect: state.shot.width / state.shot.height,
            });
            return { status: 'ok', entry, note: '只保存语义标签与相对几何，不保存用户输入内容。' };
          }
          throw fail('invalid_request', 'memory op must be remember|recall|list|forget');
        }
        case 'computer_find_text': {
          const query = typeof args.query === 'string' ? args.query.trim() : '';
          if (query.length === 0) throw fail('invalid_request', 'find_text needs a non-empty query');
          if (query.length > 200) throw fail('invalid_request', 'find_text query exceeds 200 characters');
          const minScore = clampNumber(args.min_score, 0, 1, 0.72);
          const maxResults = clampNumber(args.max_results, 1, 20, 5);
          const shot = await captureScreenshot(settings, timeouts.commandMs, 'jpeg');
          let raw;
          try {
            raw = await callBridge('ocr_locate', { imagePath: shot.path }, timeouts.commandMs);
          } catch (error) {
            if (error && error.code === 'permission_needed') throw error;
            throw fail('ocr_unavailable', `屏幕文字定位不可用：${error?.message ?? error}`);
          }
          const matches = scoreOcrCandidates(raw, query, minScore, maxResults);
          scheduleIdleShutdown();
          return {
            query,
            status: matches.length > 0 ? 'found' : 'not_found',
            matches,
            image: {
              width: shot.width,
              height: shot.height,
              display_width: shot.display_width,
              display_height: shot.display_height,
            },
            screenshot_path: shot.path,
            shot_seq: shot.shot_seq,
            captured_at: shot.captured_at,
            coordinate_space: 'image',
            note: matches.length > 0
              ? 'matches[].target 可直接作为 computer_click 的 target；坐标基于最新截图 image 坐标。'
              : '未找到达到阈值的匹配文字；不要猜测坐标，可重新截图或换一个更准确的文字片段再查。',
          };
        }
        case 'computer_click': {
          const button = buttonOf(args.mouse_button);
          if (args.cua_toggle === 'down' || args.cua_toggle === 'up') {
            const toggleKey = `mouse:${button}:${args.cua_toggle}`;
            const toggleDenied = actionGuard.check(toggleKey);
            if (toggleDenied !== null) throw fail(toggleDenied.code, toggleDenied.message);
            const ops = [{ op: args.cua_toggle === 'down' ? 'button_down' : 'button_up', button }];
            const result = await execOpsWithVerify(ops, args, undefined, timeouts);
            actionGuard.record(toggleKey, result && result.verification ? result.verification.changed === true : null);
            scheduleIdleShutdown();
            return result;
          }
          const { x, y } = requireCoordinateTarget(args.target, toolName);
          const count = Math.min(Math.max(Number(args.click_count) || 1, 1), 3);
          const mods = modifiersToKeyNames(args.modifiers);
          if (args.strategy === 'a11y') {
            throw fail('action_unavailable', 'strategy=a11y 在本平台不可用（没有无障碍树）；请使用坐标点击');
          }
          if (args.move_only === true) {
            const result = await execOpsWithVerify([{ op: 'move', x, y }], args, args.coordinate_space, timeouts);
            scheduleIdleShutdown();
            return { ...result, moved: true };
          }
          const holdMs = clampNumber(args.hold_ms, 0, 5000, 0);
          const actionKey = `click:${x},${y}:${count}:${button}`;
          const repeatDenied = actionGuard.check(actionKey);
          if (repeatDenied !== null) throw fail(repeatDenied.code, repeatDenied.message);
          const ops = [{ op: 'move', x, y }];
          for (const key of mods) ops.push({ op: 'key_down', key });
          for (let i = 0; i < count; i += 1) {
            ops.push({ op: 'button_down', button });
            if (holdMs > 0) ops.push({ op: 'sleep', ms: holdMs });
            ops.push({ op: 'button_up', button });
          }
          for (const key of [...mods].reverse()) ops.push({ op: 'key_up', key });
          const result = await execOpsWithVerify(ops, args, args.coordinate_space, timeouts);
          actionGuard.record(actionKey, result && result.verification ? result.verification.changed === true : null);
          scheduleIdleShutdown();
          return result;
        }
        case 'computer_drag': {
          const from = requireCoordinateTarget(args.from_target ?? args.from, toolName);
          const to = requireCoordinateTarget(args.to ?? args.to_target, toolName);
          const mods = modifiersToKeyNames(args.modifiers);
          const button = buttonOf(args.mouse_button);
          const steps = clampNumber(args.steps, 1, 50, 6);
          const durationMs = clampNumber(args.duration_ms, 0, 5000, 0);
          const stepSleep = durationMs > 0 ? Math.max(1, Math.round(durationMs / steps)) : 0;
          const ops = [{ op: 'move', x: from.x, y: from.y }];
          for (const key of mods) ops.push({ op: 'key_down', key });
          ops.push({ op: 'button_down', button });
          for (let i = 1; i <= steps; i += 1) {
            ops.push({
              op: 'move',
              x: Math.round(from.x + (to.x - from.x) * (i / steps)),
              y: Math.round(from.y + (to.y - from.y) * (i / steps)),
            });
            if (stepSleep > 0) ops.push({ op: 'sleep', ms: stepSleep });
          }
          ops.push({ op: 'button_up', button });
          for (const key of [...mods].reverse()) ops.push({ op: 'key_up', key });
          const result = await execOpsWithVerify(ops, args, args.coordinate_space, timeouts);
          scheduleIdleShutdown();
          return result;
        }
        case 'computer_scroll': {
          const { x, y } = requireCoordinateTarget(args.target, toolName);
          const scrollKey = `scroll:${x},${y}:${String(args.scroll_direction ?? 'down')}:${Number(args.scroll_amount) || 1}`;
          const scrollDenied = actionGuard.check(scrollKey);
          if (scrollDenied !== null) throw fail(scrollDenied.code, scrollDenied.message);
          let ops;
          if (args.delta_lines_x !== undefined || args.delta_lines_y !== undefined) {
            const dx = Math.min(10, Math.max(-10, Math.trunc(Number(args.delta_lines_x) || 0)));
            const dy = Math.min(10, Math.max(-10, Math.trunc(Number(args.delta_lines_y) || 0)));
            if (dx === 0 && dy === 0) {
              return { action_sent: false, note: 'scroll delta is zero; no input sent' };
            }
            ops = [{ op: 'move', x, y }];
            if (dy !== 0) ops.push({ op: 'wheel', axis: 'vertical', value: -dy });
            if (dx !== 0) ops.push({ op: 'wheel', axis: 'horizontal', value: -dx });
          } else {
            const direction = String(args.scroll_direction ?? 'down');
            if (!['up', 'down', 'left', 'right'].includes(direction)) {
              throw fail('invalid_request', `unsupported scroll_direction: ${direction}`);
            }
            ops = [{ op: 'move', x, y }, ...wheelOps(direction, args.scroll_amount)];
          }
          const result = await execOpsWithVerify(ops, args, args.coordinate_space, timeouts);
          actionGuard.record(scrollKey, result && result.verification ? result.verification.changed === true : null);
          scheduleIdleShutdown();
          return result;
        }
        case 'computer_type': {
          const text = String(args.text ?? '');
          if (text.length === 0) return { action_sent: false, note: 'text 为空，未发送任何输入' };
          if (text.length > settings.policy.maxTextLength) {
            throw fail('invalid_request', `text exceeds ${settings.policy.maxTextLength} characters`);
          }
          if (args.target !== undefined) requireCoordinateTarget(args.target, toolName);
          if (args.strategy !== 'event') {
            const result = await execOpsWithVerify([{ op: 'paste', text }], args, undefined, timeouts);
            scheduleIdleShutdown();
            return {
              ...result,
              method: 'paste',
              verify_hint: '默认走剪贴板粘贴（会覆盖用户剪贴板）；可传 verify_change:true 等待画面变化回执。',
            };
          }
          for (const char of text) {
            if (!CHAR_KEY_TABLE.has(char)) {
              throw fail('invalid_request', 'type strategy=event 只支持 ASCII；省略 strategy 改用 paste');
            }
          }
          const ops = [];
          for (const char of text) ops.push(...charToKeyOps(char));
          const result = await execOpsWithVerify(ops, args, args.coordinate_space, timeouts);
          scheduleIdleShutdown();
          return { ...result, method: 'event' };
        }
        case 'computer_paste': {
          const text = String(args.text ?? '');
          if (text.length === 0 || text.length > settings.policy.maxTextLength) {
            throw fail('invalid_request', `paste text must be 1..${settings.policy.maxTextLength} characters`);
          }
          const result = await execOpsWithVerify([{ op: 'paste', text }], args, undefined, timeouts);
          scheduleIdleShutdown();
          return {
            ...result,
            verify_hint: '粘贴会覆盖用户剪贴板；优先发系统 PASTE 键，失败回退 Ctrl+V。可传 verify_change:true 等待画面变化回执。',
          };
        }
        case 'computer_key': {
          if (typeof args.cua_key === 'string' && args.cua_key.trim().length > 0) {
            const direction = args.key_direction === 'down' || args.key_direction === 'up'
              ? args.key_direction
              : undefined;
            const ops = cuaKeyOps(args.cua_key, args.modifiers, direction);
            if (ops.length > MAX_OPS_PER_COMMAND) {
              throw fail('invalid_request', `key expands to ${ops.length} ops (limit ${MAX_OPS_PER_COMMAND})`);
            }
            const result = await execOpsWithVerify(ops, args, undefined, timeouts);
            scheduleIdleShutdown();
            return result;
          }
          const names = parseKeyChord(args.text);
          if (names.length === 0) throw fail('invalid_request', 'key needs a non-empty text chord (e.g. "Ctrl+A")');
          if (names.length > 5) throw fail('invalid_request', 'at most 5 keys can be held simultaneously');
          const repeat = Math.min(Math.max(Number(args.repeat) || 1, 1), 100);
          const holdMs = Math.min(Math.max(Number(args.hold_seconds) || 0, 0), 10) * 1000;
          const ops = [];
          for (let i = 0; i < repeat; i += 1) {
            for (const key of names) ops.push({ op: 'key_down', key });
            if (holdMs > 0) ops.push({ op: 'sleep', ms: Math.trunc(holdMs) });
            for (const key of [...names].reverse()) ops.push({ op: 'key_up', key });
          }
          if (ops.length > MAX_OPS_PER_COMMAND) {
            throw fail('invalid_request', `key chord expands to ${ops.length} ops (limit ${MAX_OPS_PER_COMMAND}); lower repeat`);
          }
          const result = await execOpsWithVerify(ops, args, undefined, timeouts);
          scheduleIdleShutdown();
          return result;
        }
        case 'computer_record_start': {
          const fps = clampNumber(args.fps, 1, 5, 2);
          const maxFrames = clampNumber(args.maxFrames, 1, 300, 300);
          /* 实时视觉变化门控：显式 digest:true 时才让录制侧写 ROI 摘要 sidecar；
           * 默认不传，既有录制行为完全不变。 */
          const recordArgs = { fps, maxFrames };
          if (args.digest === true) recordArgs.digest = true;
          const started = await callBridge('record_start', recordArgs, timeouts.commandMs);
          state.recordingActive = true;
          scheduleIdleShutdown();
          return started;
        }
        case 'computer_record_stop': {
          const result = await callBridge('record_stop', {}, timeouts.commandMs);
          state.recordingActive = false;
          scheduleIdleShutdown();
          return result;
        }
        /*
         * P1-3：一次提交 1-4 个顺序原子动作。每步仍走 executeTool（同一门禁/坐标换算/
         * 重复保护/校验），任一步抛错立即截断并把步号带回；验证显示 no-change 时
         * 默认停止后续派发，避免模型"点不动还接着点"。
         */
        case 'computer_actions': {
          const list = Array.isArray(args.actions) ? args.actions : [];
          if (list.length === 0 || list.length > 4) {
            throw fail('invalid_request', 'computer_actions 需要 actions 数组，1-4 个原子动作');
          }
          const outerFresh = checkShotFreshness(state.shot, args, settings, Date.now());
          const stopOnNoChange = args.stop_on_no_change !== false;
          const results = [];
          let stoppedAt = 0;
          let stoppedReason = '';
          for (let index = 0; index < list.length; index += 1) {
            const step = list[index];
            if (!isPlainObject(step) || typeof step.kind !== 'string') {
              throw fail('invalid_request', `第 ${index + 1} 步缺少 kind`);
            }
            const kind = step.kind.trim().toLowerCase();
            const tool = ACTION_STEP_TOOLS[kind];
            if (tool === undefined) {
              throw fail('invalid_request', `第 ${index + 1} 步 kind 不支持：${kind}`);
            }
            let stepResult;
            try {
              const stepArgs = actionStepArgsOf(kind, step);
              if (kind !== 'wait') {
                if (args.shot_seq !== undefined) stepArgs.shot_seq = args.shot_seq;
                if (args.max_age_ms !== undefined) stepArgs.max_age_ms = args.max_age_ms;
              }
              stepResult = await executeTool(tool, stepArgs);
            } catch (error) {
              const code = typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'internal';
              const message = error instanceof Error ? error.message : String(error);
              throw fail(code, `computer_actions 第 ${index + 1} 步（${kind}）失败：${message}`,
                error instanceof ComputerControlError ? error.actionSent === true : false);
            }
            const verification = stepResult && stepResult.verification;
            results.push({
              index: index + 1,
              kind,
              ok: true,
              ...(verification ? { verification } : {}),
              result: stepResult,
            });
            if (verification && verification.changed === false && stopOnNoChange) {
              stoppedAt = index + 1;
              stoppedReason = 'changed_false';
              break;
            }
            if (step.stop_if_changed === true && verification && verification.changed === true) {
              stoppedAt = index + 1;
              stoppedReason = 'stop_if_changed';
              break;
            }
          }
          scheduleIdleShutdown();
          return {
            status: stoppedAt > 0 ? 'stopped' : 'ok',
            shot_seq: outerFresh.shot_seq,
            steps: results,
            ...(stoppedAt > 0 ? { stopped_at: stoppedAt, stopped_reason: stoppedReason } : {}),
            note: stoppedAt > 0
              ? '批量动作已提前停止；请重新观察当前界面后再决定下一步，不要原样重放剩余动作。'
              : '批量动作已按顺序执行；请重新观察确认最终状态。',
          };
        }
        default:
          throw fail('invalid_request', `unknown Computer Use tool: ${toolName}`);
      }
    } finally {
      // 审计在 executeWithAudit 中统一写入（成功/失败都记），这里只交出目标 bundle。
      state.currentAuditBundle = auditBundle;
      void started;
    }
  }

  // 统一审计包装：只记工具名/结果/耗时，不记输入文本、截图内容或 token。
  async function executeWithAudit(toolName, args) {
    const startedAt = Date.now();
    const argObj = isPlainObject(args) ? args : {};
    const mutating = MUTATING_TOOL_SET.has(toolName);
    let explicitCommandId = '';
    if (argObj.command_id !== undefined) {
      if (typeof argObj.command_id !== 'string' || argObj.command_id.trim().length === 0
        || argObj.command_id.trim().length > 128) {
        audit({ tool: toolName, ok: false, code: 'invalid_request', ms: Date.now() - startedAt });
        throw fail('invalid_request', 'command_id 必须是 1-128 字符字符串', false);
      }
      explicitCommandId = argObj.command_id.trim();
    }
    const commandId = explicitCommandId || (mutating ? `cua-${crypto.randomUUID()}` : '');
    /* P0-1：显式 command_id 在 TTL 内幂等重放上次结果/失败，绝不重复执行已发送动作。 */
    if (explicitCommandId && mutating) {
      const cached = commandCache.get(explicitCommandId);
      if (cached !== null) {
        const saved = isPlainObject(cached.value) ? cached.value : {};
        if (saved.ok === true) {
          const replay = isPlainObject(saved.result)
            ? { ...saved.result, command_id: explicitCommandId, duplicate: true }
            : saved.result;
          audit({ tool: toolName, command_id: explicitCommandId, duplicate: true, ok: true, ms: Date.now() - startedAt });
          return replay;
        }
        const replayCode = typeof saved.code === 'string' && saved.code.length > 0 ? saved.code : 'internal';
        const replayMessage = typeof saved.message === 'string' && saved.message.length > 0
          ? saved.message : '命令已失败（幂等重放）';
        audit({ tool: toolName, command_id: explicitCommandId, duplicate: true, ok: false, code: replayCode, ms: Date.now() - startedAt });
        const replayError = fail(replayCode, replayMessage, saved.actionSent === true);
        replayError.commandId = explicitCommandId;
        throw replayError;
      }
    }
    try {
      /*
       * MOSS模式门禁（2026-12-22）：dry-run / guide 只允许观察类工具，
       * 写操作在进入 :cua 桥之前就被拦住；未武装或 drive 模式时完全放行，
       * 不影响普通 CUA 会话。门禁放在审计包装内，拦截也会留下审计记录。
       */
      const companionGate = typeof opts.companionGate === 'function' ? opts.companionGate(toolName) : null;
      if (companionGate !== null && companionGate !== undefined) {
        throw fail(companionGate.code || 'companion_readonly',
          companionGate.message || `MOSS模式已拦截 ${toolName}`);
      }
      const guardDenied = progressGuard.check(toolName);
      if (guardDenied !== null) {
        throw fail(guardDenied.code, guardDenied.message);
      }
      const result = await executeTool(toolName, args);
      const shaped = mutating && commandId !== '' && isPlainObject(result)
        ? { ...result, command_id: commandId }
        : result;
      if (mutating && commandId !== '') commandCache.put(commandId, { ok: true, result: shaped });
      state.lastError = '';
      const bundle = state.currentAuditBundle;
      state.currentAuditBundle = '';
      audit({
        tool: toolName,
        ...(bundle ? { bundle } : {}),
        ...(mutating && commandId !== '' ? { command_id: commandId } : {}),
        ok: true,
        ms: Date.now() - startedAt,
      });
      return shaped;
    } catch (error) {
      const code = typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'internal';
      const message = error instanceof Error ? error.message : String(error);
      const actionSent = error instanceof ComputerControlError ? error.actionSent === true : false;
      state.lastError = message;
      if (mutating && commandId !== '') {
        commandCache.put(commandId, { ok: false, code, message, actionSent });
        if (error !== null && typeof error === 'object') {
          try { error.commandId = commandId; } catch { /* ignore */ }
        }
      }
      if (code !== 'cua_circuit_open' && CUA_HARD_FAILURE_CODES.has(code)) {
        progressGuard.recordFailure(code);
      }
      const bundle = state.currentAuditBundle;
      state.currentAuditBundle = '';
      audit({
        tool: toolName,
        ...(bundle ? { bundle } : {}),
        ...(mutating && commandId !== '' ? { command_id: commandId } : {}),
        ok: false,
        code,
        ms: Date.now() - startedAt,
      });
      throw error;
    }
  }

  function isLoopbackRequest(request) {
    const host = String(request.headers.host || '');
    if (!/^127\.0\.0\.1:\d+$/.test(host)) return false;
    if (!['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)) return false;
    if (request.headers.origin && request.headers.origin !== `http://${host}`) return false;
    if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) return false;
    return true;
  }
  function sendJson(response, code, body) {
    const text = JSON.stringify(body);
    response.writeHead(code, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(text),
    });
    response.end(text);
  }
  async function readJsonBody(request, limit) {
    let body = '';
    for await (const chunk of request) {
      body += chunk.toString('utf8');
      if (Buffer.byteLength(body) > limit) throw new Error('body too large');
    }
    const parsed = JSON.parse(body || '{}');
    if (!isPlainObject(parsed)) throw new Error('body must be a JSON object');
    return parsed;
  }

  ctx.webServer.register({
    kind: 'exact',
    path: '/dshm-computer-control/status',
    auth: 'required',
    handler: async (request, response) => {
      if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      if (request.method !== 'GET') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
      try {
        const settings = loadSettings();
        // 状态查询只读：不在这里拉起 :cua，避免打开「设备与连接」时闪出透明执行端窗口。
        // 权限状态读主进程探针 permission-probe.json（ArkTS 主进程每秒刷新），
        // 执行端 :cua 没在运行时也能立刻识别已授予的「辅助操作」「截屏」。
        // 仅在用户明确开启/点「去开启权限」或执行电脑控制工具时才由 waitForToken 写 start.request。
        // 已开启但任一权限被撤销 ⇒ 自动关闭（不自动重开）并给出一次性提示。
        let notice = '';
        const status = readStatus();
        const probe = readPermissionProbe();
        const permSource = probe !== null
          ? probe
          : (status && isPlainObject(status.permissions) ? status.permissions : null);
        const permissionsRevoked = permSource !== null
          && (permSource.controlDevice !== true || permSource.screenCapture !== true);
        if (settings.enabled && permissionsRevoked) {
          settings.enabled = false;
          try { saveSettings(settings); } catch { /* ignore */ }
          notice = 'permissions_revoked';
          state.lastNotice = notice;
          void stopHelper(true);
        } else if (settings.enabled && status === null && readToken().length > 0) {
          // helper 刚起还没写首份 status：先按当前状态展示，下一拍 1s 内收敛。
        } else if (state.lastNotice === 'permissions_revoked' && settings.enabled) {
          state.lastNotice = '';
        }
        scheduleIdleShutdown();
        sendJson(response, 200, statusSnapshot({ notice }));
      } catch (error) {
        sendJson(response, 500, { ok: false, error: String(error?.message ?? error) });
      }
    },
  });

  ctx.webServer.register({
    kind: 'exact',
    path: '/dshm-computer-control/settings',
    auth: 'required',
    handler: async (request, response) => {
      if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      if (request.method !== 'POST') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
      if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
        sendJson(response, 415, { ok: false, error: 'content-type' }); return;
      }
      try {
        const body = await readJsonBody(request, 2048);
        const settings = loadSettings();
        if (body.action === 'open-permission') {
          if (!supported) { sendJson(response, 400, { ok: false, error: 'unsupported', message: '电脑控制仅支持鸿蒙 PC / 2in1 的 entry 安装包' }); return; }
          const permission = body.permission === 'control' || body.permission === 'screen' ? body.permission : '';
          // 已经授予的权限不再写 permission.request / 不再跳系统设置页：
          // 面板缓存、旧会话或模型重复请求都不能把用户反复带去「去开启」。
          const snapshot = statusSnapshot();
          const alreadyGranted = permission === 'control'
            ? snapshot.permissions.controlDevice === true
            : permission === 'screen'
              ? snapshot.permissions.screenCapture === true
              : snapshot.permissions.controlDevice === true && snapshot.permissions.screenCapture === true;
          if (alreadyGranted) {
            scheduleIdleShutdown();
            sendJson(response, 200, {
              ...snapshot,
              ok: true,
              requested: false,
              alreadyGranted: true,
              permission,
              message: permission === 'control'
                ? '「辅助操作」已开启，无需重复设置'
                : permission === 'screen'
                  ? '「截屏」已开启，无需重复设置'
                  : '两项权限均已开启，无需重复设置',
            });
            return;
          }
          // 只写 permission.request：由 ArkTS 主进程 CuaLauncher 直接打开系统设置页，
          // 不再等待/拉起 :cua（拉起会闪一下透明执行端窗口）。
          writePermissionRequest(permission);
          scheduleIdleShutdown();
          sendJson(response, 200, {
            ...snapshot,
            ok: true,
            requested: true,
            alreadyGranted: false,
            permission,
            message: permission === 'control'
              ? '已打开「辅助操作」系统设置页；开启后请返回这里'
              : permission === 'screen'
                ? '已打开「截屏」系统设置页；开启后请返回这里'
                : '已打开系统设置权限引导；开启后请先关闭应用再切换开关，或按系统提示操作',
          });
          return;
        }
        if (body.action === 'stop') {
          await stopHelper(false);
          sendJson(response, 200, statusSnapshot());
          return;
        }
        if (typeof body.enabled === 'boolean') {
          if (body.enabled === true) {
            if (!supported) {
              sendJson(response, 400, { ok: false, error: 'unsupported', message: '电脑控制仅支持鸿蒙 PC / 2in1 的 entry 安装包' });
              return;
            }
            // 权限判定只读主进程探针，不为了检查权限拉起 :cua（会闪透明窗口）。
            const snapshot = statusSnapshot();
            if (snapshot.permissions.controlDevice !== true || snapshot.permissions.screenCapture !== true) {
              sendJson(response, 200, {
                ...snapshot,
                ok: false,
                error: 'permission_needed',
                message: '请先点「去开启权限」，在系统设置中开启「辅助操作」与「截屏」两项权限；开启后回到这里重新打开开关。',
              });
              return;
            }
            saveSettings({ ...settings, enabled: true });
            scheduleIdleShutdown();
            sendJson(response, 200, statusSnapshot());
            return;
          }
          saveSettings({ ...settings, enabled: false });
          await stopHelper(false);
          sendJson(response, 200, statusSnapshot());
          return;
        }
        if (isPlainObject(body.policy) || isPlainObject(body.timeouts) || isPlainObject(body.observe)) {
          saveSettings({
            ...settings,
            observe: isPlainObject(body.observe) ? { ...settings.observe, ...body.observe } : settings.observe,
            timeouts: isPlainObject(body.timeouts) ? { ...settings.timeouts, ...body.timeouts } : settings.timeouts,
            policy: isPlainObject(body.policy) ? { ...settings.policy, ...body.policy } : settings.policy,
            cache: isPlainObject(body.cache) ? { ...settings.cache, ...body.cache } : settings.cache,
          });
          sendJson(response, 200, { ok: true, ...loadSettings() });
          return;
        }
        sendJson(response, 400, { ok: false, error: 'bad request' });
      } catch (error) {
        sendJson(response, 400, { ok: false, error: 'bad request', message: String(error?.message ?? error) });
      }
    },
  });

  ctx.webServer.register({
    kind: 'exact',
    path: '/dshm-computer-control/tool',
    auth: 'anonymous',
    handler: async (request, response) => {
      try {
        if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized', message: 'token required' }); return; }
        const host = request.headers.host || '';
        if (!/^127\.0\.0\.1:\d+$/.test(host)
          || !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)) {
          sendJson(response, 403, { ok: false, code: 'forbidden', message: 'forbidden' });
          return;
        }
        if (request.method !== 'POST') { sendJson(response, 405, { ok: false, code: 'method', message: 'method' }); return; }
        if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
          sendJson(response, 415, { ok: false, code: 'content_type', message: 'content-type' }); return;
        }
        if (!supported) {
          sendJson(response, 200, { ok: false, code: 'unsupported', message: '电脑控制仅支持鸿蒙 PC / 2in1 的 entry 安装包', action_sent: false });
          return;
        }
        const body = await readJsonBody(request, 64 * 1024);
        const toolName = typeof body.tool === 'string' ? body.tool.trim() : '';
        if (toolName === '') { sendJson(response, 400, { ok: false, code: 'invalid_request', message: 'missing tool', action_sent: false }); return; }
        try {
          const data = await executeWithAudit(toolName, body.args);
          sendJson(response, 200, { ok: true, data });
        } catch (error) {
          const code = typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'internal';
          const message = error instanceof Error ? error.message : String(error);
          const actionSent = error instanceof ComputerControlError ? error.actionSent === true : false;
          const commandId = typeof error?.commandId === 'string' && error.commandId.length > 0 ? error.commandId : '';
          diag(`电脑控制：工具 ${toolName} 失败 code=${code}：${message.slice(0, 160)}`);
          sendJson(response, 200, {
            ok: false,
            code,
            message,
            action_sent: actionSent,
            ...(commandId.length > 0 ? { command_id: commandId } : {}),
          });
        }
      } catch (error) {
        sendJson(response, 500, { ok: false, code: 'internal', message: String(error?.message ?? error), action_sent: false });
      }
    },
  });

  // 桥目录无需在注册时创建：只有真正发起 start/screenshot 时才落文件（冷启动零副作用）。
  diag(`电脑控制：已注册，supported=${supported} form=${deviceForm || 'unknown'} module=${entryModule || 'unknown'} bridge=${bridgeDir}`);
  return {
    bridgeDir,
    supported,
    /* 进程内直连入口（Fast Pilot 等宿主模块用）：避免在 HTTP 路由处理中再次请求同一 webServer 造成自锁。 */
    callTool: async (toolName, args) => executeWithAudit(toolName, args),
    /* 预热执行端：MOSS 开启时提前拉起 :cua，避免首次基础操作等 1s 启动轮询。 */
    warm: () => {
      try {
        if (!loadSettings().enabled) return false;
        if (aliveToken().length > 0) return true;
        writeStartRequest();
        return true;
      } catch { return false; }
    },
  };
}

module.exports = {
  registerComputerControl,
  createCuaProgressGuard,
  createCuaActionGuard,
  createCommandCache,
  checkShotFreshness,
  createControlMemoryStore,
  CUA_HARD_FAILURE_CODES,
  textSimilarity,
  scoreOcrCandidates,
  bridgeDirFor,
  normalizeSettings,
  parseKeyChord,
  modifiersToKeyNames,
  wheelOps,
  requireCoordinateTarget,
  resolveAppRef,
  isDeniedBundle,
  sensitiveCategoryOf,
  CURATED_APPS,
  TOOL_NAMES,
  BRIDGE_DIR_NAME,
  SETTINGS_DEFAULTS,
};
