'use strict';
/*
 * dshm-browser-arkweb.cjs —— 宿主侧 ArkWeb 内嵌浏览器桥（文件队列）。
 *
 * 与海泰浏览器扩展桥（/dshm-browser/* 的 WS 客户端）并列，供 browser_* 工具在没有扩展或
 * 手机/平板场景下驱动 DSHM 自己的 ArkWeb 浏览器面（platform/src/main/ets/view/BrowserSurface.ets）。
 *
 * 协议（目录：<DSHM_HOME>/browser-arkweb）：
 *   · ArkTS 侧（BrowserSurface）轮询 `cmd-<id>.json`，执行后写 `ack-<id>.json`：
 *       cmd: { id, tool, args, timeoutMs, requestedAt }
 *       ack: { id, ok: true, result: {...} } 或 { id, ok: false, error }
 *   · ArkTS 周期性写 `status.json`（心跳）：{ updatedAt, mounted, active, ready, url, title }
 *   · 宿主调用 invoke(tool,args,timeoutMs) 写 cmd 并等 ack；超时/缺失都抛出可行动错误。
 *
 * 只读写本队列目录，不执行任意脚本；所有页面操作由 ArkTS Web 控制器按 tool 白名单解释。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const QUEUE_DIR_NAME = 'browser-arkweb';
const BRIDGE_PROTOCOL_VERSION = 1;
const STATUS_TTL_MS = 12000;
const STALE_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 30000;

/**
 * 读取并解析 JSON 文件，区分「不存在 / 空文件 / 损坏」三类失败。
 * 不再用 endsWith('}') 判断：两端都可能有尾换行/空白（旧版 ArkTS 就带 `\n`），
 * 尾换行导致的整体失效（2026-12-17 反馈 #133）由这里的 trim() + JSON.parse 兜住。
 */
function readJsonDetailed(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    const missing = error && error.code === 'ENOENT';
    return { value: null, reason: missing ? 'missing' : 'unreadable', detail: missing ? '' : String(error?.message || error) };
  }
  const trimmed = String(text || '').trim();
  if (!trimmed) return { value: null, reason: 'empty', detail: '' };
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    return { value: null, reason: 'malformed', detail: String(error?.message || error) };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { value: null, reason: 'malformed', detail: 'root is not a JSON object' };
  }
  return { value: parsed, reason: null, detail: '' };
}

function readJson(file) {
  return readJsonDetailed(file).value;
}

function writeJsonAtomic(file, value) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value), 'utf8');
  fs.renameSync(temp, file);
}

function create(options = {}) {
  const home = path.resolve(String(options.home || process.env.DSHM_HOME || ''));
  if (!home || home === path.parse(home).root) throw new Error('browser arkweb: DSHM_HOME unavailable');
  const queueDir = path.join(home, QUEUE_DIR_NAME);
  const diag = typeof options.diag === 'function' ? options.diag : () => {};
  let seq = 0;

  function ensureDir() {
    try { fs.mkdirSync(queueDir, { recursive: true }); } catch { /* 目录已存在或稍后重试 */ }
  }

  function status() {
    const info = readJsonDetailed(path.join(queueDir, 'status.json'));
    const raw = info.value;
    if (!raw) {
      return {
        available: false,
        fresh: false,
        active: false,
        ready: false,
        mounted: false,
        url: '',
        title: '',
        updatedAt: 0,
        statusReason: info.reason,
        statusDetail: info.detail,
        protocolVersion: 0
      };
    }
    const updatedAt = Number(raw.updatedAt) || 0;
    const fresh = updatedAt > 0 && Date.now() - updatedAt <= STATUS_TTL_MS;
    return {
      available: fresh,
      fresh,
      active: raw.active === true,
      ready: raw.ready === true,
      mounted: raw.mounted === true,
      url: typeof raw.url === 'string' ? raw.url : '',
      title: typeof raw.title === 'string' ? raw.title : '',
      updatedAt,
      statusReason: fresh ? null : 'stale',
      statusDetail: '',
      protocolVersion: Number(raw.protocolVersion) || 0
    };
  }

  function reapStale() {
    let names = [];
    try { names = fs.readdirSync(queueDir); } catch { return; }
    const now = Date.now();
    for (const name of names) {
      if (!name.startsWith('cmd-') && !name.startsWith('ack-')) continue;
      const full = path.join(queueDir, name);
      try {
        const stat = fs.statSync(full);
        if (now - stat.mtimeMs > STALE_MS) fs.unlinkSync(full);
      } catch { /* 忽略清理失败 */ }
    }
  }

  async function invoke(tool, args, timeoutMs) {
    ensureDir();
    reapStale();
    const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(180000, Math.max(3000, Math.round(timeoutMs))) : DEFAULT_TIMEOUT_MS;
    seq += 1;
    const id = `${Date.now()}-${seq}-${crypto.randomBytes(4).toString('hex')}`;
    const cmdPath = path.join(queueDir, `cmd-${id}.json`);
    const ackPath = path.join(queueDir, `ack-${id}.json`);
    const command = {
      id,
      tool: String(tool || ''),
      args: args && typeof args === 'object' ? args : {},
      timeoutMs: timeout,
      requestedAt: Date.now()
    };
    try {
      writeJsonAtomic(cmdPath, command);
    } catch (error) {
      throw new Error(`ArkWeb 浏览器桥无法写入命令：${error?.message || String(error)}`);
    }
    const deadline = Date.now() + timeout + 2500;
    try {
      while (Date.now() < deadline) {
        const info = readJsonDetailed(ackPath);
        if (info.reason !== null && info.reason !== 'missing') {
          try { fs.unlinkSync(ackPath); } catch { /* ignore */ }
          const detail = info.detail ? `：${info.detail}` : '';
          throw new Error(`ArkWeb 浏览器回执格式错误（${info.reason}${detail}）`);
        }
        if (info.value) {
          const ack = info.value;
          try { fs.unlinkSync(ackPath); } catch { /* ignore */ }
          try { fs.unlinkSync(cmdPath); } catch { /* ignore */ }
          if (ack.id !== id) throw new Error('ArkWeb 浏览器桥回执 id 不匹配');
          if (ack.protocolVersion !== undefined && Number(ack.protocolVersion) > BRIDGE_PROTOCOL_VERSION) {
            throw new Error(`ArkWeb 浏览器桥回执协议版本过新：${ack.protocolVersion} > ${BRIDGE_PROTOCOL_VERSION}`);
          }
          if (ack.ok !== true) throw new Error(typeof ack.error === 'string' && ack.error.length > 0 ? ack.error : `ArkWeb 浏览器执行 ${tool} 失败`);
          return ack.result;
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      const current = status();
      const state = `mounted=${current.mounted} ready=${current.ready} active=${current.active} available=${current.available}`
        + `${current.url ? ` url=${current.url.slice(0, 160)}` : ''}`
        + `${current.statusReason ? ` statusReason=${current.statusReason}` : ''}`
        + ' ack=missing';
      const hint = current.available
        ? `浏览器面在线但未在限定时间内回执（页面加载可能过慢、命令未消费或已取消；${state}）。`
        : `ArkWeb 浏览器面不可用或未回执（客户端可能未打开、已退到后台，或状态文件尚未写出；${state}）。`;
      throw new Error(`ArkWeb 浏览器执行 ${tool} 超时：${hint}`);
    } finally {
      try { fs.unlinkSync(cmdPath); } catch { /* 已被消费或不存在 */ }
    }
  }

  diag(`browser-arkweb：桥就绪 dir=${queueDir}`);
  return { queueDir, status, invoke, ensureDir };
}

module.exports = { create };
