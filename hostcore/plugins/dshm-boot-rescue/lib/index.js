// dshm-boot-rescue v1.2.0 — 合并版入口（安全中心：启动救援 + 备份/恢复）。
//
// 形态（与 v1.0.0 安全插件同一套端侧约束）：
//   · 纯宿主插件，export function apply(ctx)；零第三方运行依赖；只用 Node 内置模块；
//   · 零静态 inject、无 dsh.client：webServer/loader 全部 ctx.get 判空 + 有界重试，
//     拿不到服务只降级写日志，绝不让插件进入 pending（这正是事故要救的故障模式）；
//   · 统一面板 = 单文件、零依赖、由 webServer.tapIndex 注入的 lib/client.js；
//     失败页救援与正常页安全中心共用同一套宿主状态接口；
//   · 救援、备份、恢复、快照写接口全部走本机回环 + 同源 + Host/Origin 校验；
//   · 备份/恢复服务在 lib/backup-service.js（由 lib/index.js 挂载），
//     既有 dshm-backup 插件共存时进入「共存只读」（见 lib/coexistence.js）。
//
// 验证状态：r17 候选（1.2.0）。本机无 Node/Chromium，Node 测试、Chromium 测试与
// npm pack 均未在本机执行；r17 真机验收尚未执行；跨版本恢复与完整真实救援/备份/
// 恢复链、手机与平板均未验收。可见证据只有 Python 静态检查与代码审查。

import { readFileSync, promises as fsp } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { attachRescue, assertMutationRequest, isLoopbackAddress, scanInstalledPluginEntries } from "./rescue.js";
export { scanInstalledPluginEntries };
import { createBackupService } from "./backup-service.js";
import { detectLegacyBackupCoexistence, unknownCoexistence } from "./coexistence.js";

export const name = "dshm-boot-rescue";
export const version = readOwnVersion();

const appliedContexts = new WeakSet();

function readOwnVersion() {
  try {
    const manifest = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"));
    return typeof manifest.version === "string" && manifest.version.length > 0 ? manifest.version : "0.0.0";
  } catch (_) {
    return "0.0.0";
  }
}

function errText(error) {
  if (error === null || error === undefined) return "unknown error";
  if (typeof error === "string") return error;
  if (typeof error.message === "string" && error.message.length > 0) return error.message;
  try {
    return String(error);
  } catch (_) {
    return "unknown error";
  }
}

function unavailableBackupService(error) {
  var reason = "备份服务初始化失败（已降级为不可用，不影响救援与宿主启动）：" + errText(error);
  return {
    runtime: { coexist: { state: "unknown", writeAllowed: false, reason: reason }, writeBlocked: true, writeBlockedReason: reason, readOnly: true, readOnlyReason: reason },
    buildState: async function () {
      return {
        ok: false,
        unavailable: true,
        error: reason,
        writeAllowed: false,
        writeBlockedReason: reason,
        coexistence: null,
        backups: [],
      };
    },
    handle: async function (req, res, subpath) {
      if (typeof subpath === "string" && subpath.indexOf("/backup") === 0) {
        try {
          if (res && !res.writableEnded) {
            res.writeHead(503, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
            res.end(JSON.stringify({ ok: false, error: reason, code: "BACKUP_UNAVAILABLE" }));
          }
        } catch (_) {
          // ignore
        }
        return true;
      }
      return false;
    },
    applyCoexistence: function () { return { writeAllowed: false, started: false, reason: reason }; },
    startSchedulers: function () {},
  };
}

// ── 气泡外观偏好（窄化 Host 私有文件） ──────────────────────────────────
const UI_PREFS_DIR = "dshm-boot-rescue";
const UI_PREFS_FILE = "bubble-ui.json";
const UI_BODY_LIMIT = 3 * 1024 * 1024;
const UI_IMAGE_LIMIT = 2 * 1024 * 1024;
const UI_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const UI_DEFAULT_TEXT = "安全中心";
const UI_DEFAULT_BG = "#1d232b";
const UI_DEFAULT_FG = "#ffffff";
const UI_DEFAULT_SCALE = 100;
const uiWriteQueues = new WeakMap();

function uiError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function uiJson(res, statusCode, value) {
  try {
    if (!res || res.writableEnded) return;
    res.writeHead(statusCode, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(value));
  } catch (_) {
    // ignore
  }
}

export function defaultUiPrefs() {
  return {
    text: UI_DEFAULT_TEXT,
    bg: UI_DEFAULT_BG,
    fg: UI_DEFAULT_FG,
    scale: UI_DEFAULT_SCALE,
    hideBubble: true,
    image: null,
  };
}

function sanitizeUiText(value) {
  if (typeof value !== "string") throw uiError(400, "text must be a string", "invalid-text");
  let text = value.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!text) text = UI_DEFAULT_TEXT;
  return text.length > 12 ? text.slice(0, 12) : text;
}

function normalizeUiColor(value, field) {
  if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value)) {
    throw uiError(400, field + " must be #RRGGBB", "invalid-color");
  }
  return value.toLowerCase();
}

function validateUiImage(image) {
  if (image === null) return null;
  if (!image || typeof image !== "object" || Array.isArray(image)) {
    throw uiError(400, "image must be null or object", "invalid-image");
  }
  const keys = Object.keys(image).sort();
  const expected = ["dataUrl", "name", "size", "type"];
  if (keys.length !== expected.length || keys.join(",") !== expected.join(",")) {
    throw uiError(400, "image fields are not allowed", "invalid-image-fields");
  }
  const type = typeof image.type === "string" ? image.type.toLowerCase() : "";
  if (UI_IMAGE_TYPES.indexOf(type) === -1) {
    throw uiError(400, "unsupported image type", "invalid-image-type");
  }
  const dataUrl = image.dataUrl;
  if (typeof dataUrl !== "string" || dataUrl.length > Math.ceil(UI_IMAGE_LIMIT / 3) * 4 + 128) {
    throw uiError(400, "image data too large", "image-too-large");
  }
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match || match[1] !== type) {
    throw uiError(400, "image must be a supported base64 data URL", "invalid-image-data");
  }
  const base64 = match[2];
  if (base64.length % 4 !== 0) {
    throw uiError(400, "invalid image base64", "invalid-image-data");
  }
  const pad = base64.slice(-2) === "==" ? 2 : base64.slice(-1) === "=" ? 1 : 0;
  const bytes = (base64.length / 4) * 3 - pad;
  if (!(bytes > 0) || bytes > UI_IMAGE_LIMIT) {
    throw uiError(400, "image exceeds 2 MiB", "image-too-large");
  }
  if (!Number.isInteger(image.size) || image.size !== bytes) {
    throw uiError(400, "image size mismatch", "invalid-image-size");
  }
  const name = typeof image.name === "string" ? image.name.trim() : "";
  if (!name || name.length > 200 || /[\u0000-\u001f\u007f/\\]/.test(name)) {
    throw uiError(400, "invalid image name", "invalid-image-name");
  }
  return { dataUrl, name, type, size: bytes };
}

export function validateUiPrefs(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw uiError(400, "invalid prefs body", "invalid-prefs");
  }
  const allowed = ["text", "bg", "fg", "scale", "hideBubble", "image"];
  const keys = Object.keys(body);
  if (keys.length !== allowed.length) {
    throw uiError(400, "prefs fields are not allowed", "invalid-prefs-fields");
  }
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) {
      throw uiError(400, "missing prefs field", "invalid-prefs-fields");
    }
  }
  const scale = body.scale;
  if (!Number.isInteger(scale) || scale < 50 || scale > 200) {
    throw uiError(400, "scale must be 50-200", "invalid-scale");
  }
  if (typeof body.hideBubble !== "boolean") {
    throw uiError(400, "hideBubble must be boolean", "invalid-hide-bubble");
  }
  return {
    text: sanitizeUiText(body.text),
    bg: normalizeUiColor(body.bg, "bg"),
    fg: normalizeUiColor(body.fg, "fg"),
    scale,
    hideBubble: body.hideBubble,
    image: validateUiImage(body.image),
  };
}

export function uiPrefsFilePath(runtime) {
  const home = runtime && typeof runtime.homeDir === "string" ? runtime.homeDir : "";
  if (!home) return "";
  return join(home, UI_PREFS_DIR, UI_PREFS_FILE);
}

function logUiPrefs(message) {
  try {
    console.error("[dshm-boot-rescue] " + message);
  } catch (_) {
    // ignore
  }
}

function uiReason(error) {
  const text = errText(error).replace(/\s+/g, " ").trim();
  return text.length > 180 ? text.slice(0, 180) : text;
}

export async function readUiPrefsFile(runtime) {
  const file = uiPrefsFilePath(runtime);
  if (!file) {
    logUiPrefs("外观偏好：未定位数据目录，使用默认外观");
    return defaultUiPrefs();
  }
  try {
    const text = await fsp.readFile(file, "utf8");
    const parsed = JSON.parse(text);
    return validateUiPrefs(parsed);
  } catch (error) {
    logUiPrefs("外观偏好文件缺失或无效，使用默认外观：" + uiReason(error));
    return defaultUiPrefs();
  }
}

export async function writeUiPrefsFile(runtime, prefs) {
  const file = uiPrefsFilePath(runtime);
  if (!file) throw uiError(503, "no data directory for ui prefs", "ui-prefs-unavailable");
  const dir = dirname(file);
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const temporary = file + ".tmp-" + process.pid + "-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  try {
    await fsp.writeFile(temporary, JSON.stringify(prefs) + "\n", { mode: 0o600 });
    await fsp.rename(temporary, file);
  } finally {
    try { await fsp.unlink(temporary); } catch (_) { /* ignore */ }
  }
}

function enqueueUiWrite(runtime, task) {
  const previous = uiWriteQueues.get(runtime) || Promise.resolve();
  const next = previous.catch(function () { return null; }).then(task);
  uiWriteQueues.set(runtime, next);
  return next;
}

function hostHeaderIsLoopback(value) {
  const raw = String(value === null || value === undefined ? "" : value).trim().toLowerCase();
  if (!raw) return false;
  let host = raw;
  if (host.charAt(0) === "[") {
    const end = host.indexOf("]");
    if (end === -1) return false;
    host = host.slice(1, end);
  } else {
    const parts = host.split(":");
    if (parts.length === 2) host = parts[0];
  }
  return host === "localhost" || isLoopbackAddress(host);
}

function assertUiReadRequest(req) {
  const remoteAddress = req && req.socket ? req.socket.remoteAddress : "";
  if (!isLoopbackAddress(remoteAddress)) {
    throw uiError(403, "remote read is disabled", "remote-read-disabled");
  }
  const headers = (req && req.headers) || {};
  if (!hostHeaderIsLoopback(headers.host)) {
    throw uiError(403, "host must be a loopback address", "non-loopback-host");
  }
  const fetchSite = String(headers["sec-fetch-site"] === undefined ? "" : headers["sec-fetch-site"]).toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    throw uiError(403, "cross-origin read denied", "cross-origin");
  }
  const origin = headers.origin;
  if (origin) {
    let parsed = null;
    try {
      parsed = new URL(origin);
    } catch (_) {
      throw uiError(403, "invalid origin", "invalid-origin");
    }
    if (!headers.host || parsed.host !== headers.host) {
      throw uiError(403, "origin does not match host", "origin-mismatch");
    }
  }
}

async function readUiBody(req) {
  const headers = (req && req.headers) || {};
  const contentLength = Number(headers["content-length"]);
  if (Number.isFinite(contentLength) && contentLength > UI_BODY_LIMIT) {
    throw uiError(413, "request body too large", "body-too-large");
  }
  let size = 0;
  const chunks = [];
  try {
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > UI_BODY_LIMIT) throw uiError(413, "request body too large", "body-too-large");
      chunks.push(buffer);
    }
  } catch (error) {
    if (error && error.code === "body-too-large") throw error;
    throw uiError(400, "read request body failed", "body-read-error");
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) throw uiError(400, "empty request body", "invalid-json");
  try {
    return JSON.parse(text);
  } catch (_) {
    throw uiError(400, "invalid JSON body", "invalid-json");
  }
}

export async function handleUiPrefs(runtime, req, res, subpath) {
  if (subpath !== "/ui-prefs" && subpath !== "/ui-prefs/") return false;
  try {
    const method = String(req && req.method ? req.method : "GET").toUpperCase();
    if (method === "GET") {
      assertUiReadRequest(req);
      const prefs = await readUiPrefsFile(runtime);
      uiJson(res, 200, { ok: true, prefs });
      return true;
    }
    if (method === "PUT") {
      assertMutationRequest(req);
      const body = await readUiBody(req);
      const prefs = validateUiPrefs(body);
      await enqueueUiWrite(runtime, function () { return writeUiPrefsFile(runtime, prefs); });
      uiJson(res, 200, { ok: true, prefs });
      return true;
    }
    res.setHeader("allow", "GET, PUT");
    uiJson(res, 405, { ok: false, error: "method not allowed", code: "method-not-allowed" });
    return true;
  } catch (error) {
    uiJson(res, error && error.statusCode ? error.statusCode : 500, {
      ok: false,
      error: errText(error),
      code: error && error.code ? error.code : "ui-prefs-error",
    });
    return true;
  }
}

export function apply(ctx) {
  try {
    if (!ctx || typeof ctx.effect !== "function") {
      try { console.error("[dshm-boot-rescue] apply：ctx.effect 不可用，跳过（不影响宿主启动）"); } catch (_) { /* ignore */ }
      return;
    }
    if (appliedContexts.has(ctx)) return;
    appliedContexts.add(ctx);

    const clientPath = fileURLToPath(new URL("./client.js", import.meta.url));

    let backup = null;
    try {
      backup = createBackupService(ctx, { mergedVersion: version });
    } catch (error) {
      backup = unavailableBackupService(error);
      try { console.error("[dshm-boot-rescue] 备份服务初始化失败（救援继续）：" + errText(error)); } catch (_) { /* ignore */ }
    }

    const options = {
      clientPath: clientPath,
      enrichState: async function (state) {
        try {
          state.backup = await backup.buildState();
        } catch (error) {
          state.backup = { ok: false, unavailable: true, error: errText(error), writeAllowed: false, backups: [] };
        }
        state.coexistence = backup.runtime && backup.runtime.coexist ? backup.runtime.coexist : null;
        const writeAllowed = !!(state.backup && state.backup.writeAllowed === true);
        state.capabilities = {
          rescue: true,
          rescueWritable: state.writable === true,
          backupReadOnly: !writeAllowed,
          backupWrite: writeAllowed,
          backupImportPreview: true,
          legacyBackupReadOnlyDiscovery: true,
          advancedBundlesQuarantine: false,
        };
        state.limitations = [
          "Host 未启动、webServer 未监听或 tapIndex 不可用时，插件内救援与面板不可用。",
          "Host 因 required entry 未激活而退出时没有救援页面，只能外部恢复。",
          "救援写入后必须冷重启（划掉后台重新打开）；重启前不得新建会话。",
          "共存只读模式下旧 dshm-backup 备份只可读列出/校验/预览，写入全部禁用。",
          "高级 bundles 隔离本轮只在代码与文档中保留设计，不提供默认/自动操作。",
        ];
      },
      extraRoute: async function (rescueRuntime, req, res, subpath) {
        if (typeof subpath === "string" && (subpath === "/ui-prefs" || subpath === "/ui-prefs/")) {
          return handleUiPrefs(rescueRuntime, req, res, subpath);
        }
        if (typeof subpath === "string" && subpath.indexOf("/backup") === 0) {
          return backup.handle(req, res, subpath);
        }
        return false;
      },
      onAttach: function (rescueRuntime) {
        let coexist = null;
        try {
          coexist = detectLegacyBackupCoexistence(rescueRuntime, ctx);
        } catch (error) {
          coexist = unknownCoexistence("无法确认旧备份插件状态（fail closed）：" + errText(error));
        }
        if (!coexist || typeof coexist !== "object" || coexist.writeAllowed !== true) {
          if (!coexist) coexist = unknownCoexistence("共存检测未返回结果（fail closed）");
        }
        try {
          backup.applyCoexistence(coexist);
        } catch (error) {
          try {
            backup.applyCoexistence(unknownCoexistence("共存判定应用失败（fail closed）：" + errText(error)));
          } catch (_) {
            // ignore：备份服务不可用时由 fallback 服务保持写入关闭
          }
        }
      },
    };

    Promise.resolve(attachRescue(ctx, options)).catch(function (error) {
      try { console.error("[dshm-boot-rescue] attachRescue 失败（已忽略，不影响宿主启动）：" + errText(error)); } catch (_) { /* ignore */ }
    });
  } catch (error) {
    try { console.error("[dshm-boot-rescue] apply 失败（已忽略，不影响宿主启动）：" + errText(error)); } catch (_) { /* ignore */ }
  }
}
