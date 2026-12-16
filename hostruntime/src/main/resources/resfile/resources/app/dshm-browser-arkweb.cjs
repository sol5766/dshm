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
const STATUS_TTL_MS = 12000;
const STALE_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 30000;

function readJson(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    if (!text || !text.endsWith('}')) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeJsonAtomic(file, value) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value)}\n`, 'utf8');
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
    const raw = readJson(path.join(queueDir, 'status.json'));
    if (!raw) return { available: false, active: false, ready: false, mounted: false, url: '', title: '', updatedAt: 0 };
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
      updatedAt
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
        const ack = readJson(ackPath);
        if (ack) {
          try { fs.unlinkSync(ackPath); } catch { /* ignore */ }
          try { fs.unlinkSync(cmdPath); } catch { /* ignore */ }
          if (ack.id !== id) throw new Error('ArkWeb 浏览器桥回执 id 不匹配');
          if (ack.ok !== true) throw new Error(typeof ack.error === 'string' && ack.error.length > 0 ? ack.error : `ArkWeb 浏览器执行 ${tool} 失败`);
          return ack.result;
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      const current = status();
      const hint = current.available
        ? '浏览器面在线但未在限定时间内回执（页面加载可能过慢或已取消）。'
        : '应用界面未挂载 ArkWeb 浏览器面（客户端可能未打开或已退到后台）。';
      throw new Error(`ArkWeb 浏览器执行 ${tool} 超时：${hint}`);
    } finally {
      try { fs.unlinkSync(cmdPath); } catch { /* 已被消费或不存在 */ }
    }
  }

  diag(`browser-arkweb：桥就绪 dir=${queueDir}`);
  return { queueDir, status, invoke, ensureDir };
}

module.exports = { create };
