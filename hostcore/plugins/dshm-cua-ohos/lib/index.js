/**
 * DSHM OpenHarmony Computer Use provider（官方 `ui-cua` / `@deepseek-ai/dsh-cua` 的平替后端）。
 *
 * 官方 0.3.0-rc.4 只在 darwin/win32 启用 `ui-cua`，并且核心树里没有 OpenHarmony 的
 * native provider 包。本插件提供一个 provider 适配层：
 *   · 通过 `installCua(ctx, config, backend)` 复用官方应用授权（getApp 弹窗）、
 *     会话级 system input 审批、`cua` 工具注册、computer-use skill 与 guidance；
 *   · 实现官方 NativeClient 的进程内 JSONL 通道（PassThrough stdin/stdout），把协议
 *     method 映射到宿主已有的 `/dshm-computer-control/tool` 文件桥能力；
 *   · 截图由 ArkTS 执行端按 PNG 采集（官方 NativeScreenshotResult 只接受 PNG），
 *     坐标统一为整屏物理像素（window-pixels），点击/拖拽/滚动/键盘交由 `:cua` 注入。
 *
 * 平台边界：本平台没有无障碍树，`appLevelAccessibility:false`，元素级动作返回
 * ACTION_UNAVAILABLE；模型通过 `window.getScreenshot()` + 截图像素坐标操作，窗口为
 * 覆盖整屏的虚拟窗口 `1`。仍需用户在 DSHM「鸿蒙特性 → 电脑控制」开启开关并授予
 * 「辅助操作」「截屏」两项系统权限；真实权限门禁始终由宿主电脑控制模块执行。
 */
import Schema from '@deepseek-ai/schemastery';
import { CuaConfigFields } from '@deepseek-ai/dsh-cua/config';
import { installCua } from '@deepseek-ai/dsh-cua';
import { COMMON_GUIDANCE, PLATFORM_INPUT_NOTES } from '@deepseek-ai/dsh-cua/guidance';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const name = 'dshm-cua-ohos';
const TOOL_PATH = '/dshm-computer-control/tool';
const REQUEST_TIMEOUT_MS = 60_000;
const DESKTOP_BUNDLE = 'ohos.desktop';
const DISPLAY_WINDOW_ID = '1';

const CAPABILITIES = {
  platform: 'openharmony',
  systemInput: true,
  methods: [
    'activate',
    'click',
    'drag',
    'findApps',
    'getApp',
    'getCapabilities',
    'getState',
    'launchApp',
    'listApps',
    'listWindows',
    'mouseMove',
    'paste',
    'pressKey',
    'screenshot',
    'scroll',
    'sendKeyEvent',
    'show',
    'toggleMouse',
    'typeText',
  ],
  appLevelAccessibility: false,
  keyboard: ['app', 'window'],
  browser: false,
  coordinateSpace: 'screenshot-pixels',
};

/** 官方 provider Config：沿用共享字段，但默认直接用 raw `cua` 工具，不依赖端侧 PTC。 */
const Config = Schema.object({
  ...CuaConfigFields,
  agentPreset: Schema.union([Schema.string().min(1), Schema.const(false)]).default(false),
});

const inject = ['computerUse', 'tools', 'systemPrompt', 'agents'];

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
  ['harmonyos desktop', DESKTOP_BUNDLE],
  ['desktop', DESKTOP_BUNDLE],
  ['桌面', DESKTOP_BUNDLE],
]);

const FALLBACK_APPS = [
  { name: '海泰浏览器', bundle_id: 'com.haitai.htbrowser', running: false },
  { name: '微信', bundle_id: 'com.tencent.wechat.pc', running: false },
  { name: 'QQ', bundle_id: 'com.tencent.harmonyqq', running: false },
  { name: 'HarmonyOS Desktop', bundle_id: DESKTOP_BUNDLE, running: true },
  { name: 'Default Browser', bundle_id: 'com.huawei.hmos.browser', running: false },
  { name: 'Chromium', bundle_id: 'com.huawei.ohos_chromium', running: false },
  { name: 'Settings', bundle_id: 'com.huawei.hmos.settings', running: false },
  { name: 'Files', bundle_id: 'com.huawei.hmos.files', running: false },
  { name: 'Notepad', bundle_id: 'com.huawei.hmos.notepad', running: false },
  { name: 'Calculator', bundle_id: 'com.huawei.hmos.calculator', running: false },
];

class ProviderError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
  }
}

function fail(code, message) {
  return new ProviderError(code, message);
}

function textError(value) {
  return value instanceof Error ? value.message : String(value);
}

function cuaSupported(env = process.env) {
  const form = String(env.DSHM_DEVICE_FORM || '').trim().toLowerCase();
  const entryModule = String(env.DSHM_ENTRY_MODULE || '').trim().toLowerCase();
  const pcMode = String(env.DSHM_PC_MODE || '').trim() === '1';
  return (form === 'desktop' || pcMode) && entryModule === 'entry';
}

function dshmHome() {
  return String(process.env.DSHM_HOME ?? '').trim();
}

function bridgeDir() {
  const home = dshmHome();
  if (home.length === 0) throw fail('HELPER_UNAVAILABLE', 'DSHM_HOME 未设置，无法定位电脑控制桥目录');
  return path.resolve(home, '../../', 'computer-control');
}

async function readHelperPermissions() {
  const home = dshmHome();
  if (home.length === 0) return { accessibility: false, screenRecording: false };
  try {
    const status = JSON.parse(await readFile(path.resolve(home, '../../', 'computer-control', 'status.json'), 'utf8'));
    const permissions = status && typeof status.permissions === 'object' && status.permissions !== null
      ? status.permissions
      : {};
    return {
      accessibility: permissions.controlDevice === true,
      screenRecording: permissions.screenCapture === true,
    };
  } catch {
    return { accessibility: false, screenRecording: false };
  }
}

function permissionEnvelope() {
  /*
   * 官方 dsh-cua 的 systemPermissions zod 只接受 darwin/windows 两种 platform 形状，
   * 官方设置页对未知 platform 会 assertNever 崩溃。这里用 windows 兼容结构上报一个
   * “桌面未锁、可截图”的观测，避免设置页误弹“检查桌面运行环境”；真实系统权限仍由
   * 宿主电脑控制模块在每次 getCapabilities / 工具调用时校验。
   */
  return {
    platform: 'windows',
    sessionLocked: false,
    captureAvailable: true,
    elevated: true,
    helper: { name: 'DSHM 电脑控制（HarmonyOS）' },
  };
}

async function writePermissionRequest(permission) {
  const kind = permission === 'screenRecording' ? 'screen' : 'control';
  const dir = bridgeDir();
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, 'permission.request');
  const payload = `${JSON.stringify({ requestedAt: Date.now(), permission: kind })}\n`;
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(tmp, payload, 'utf8');
    await rename(tmp, target);
  } catch {
    try { await writeFile(target, payload, 'utf8'); } catch (error) {
      throw fail('PERMISSION_REQUEST_FAILED', `写入权限请求失败：${textError(error)}`);
    }
  }
}

async function hostReady() {
  const home = dshmHome();
  if (home.length === 0) throw fail('HELPER_UNAVAILABLE', 'DSHM_HOME 未设置');
  let info;
  try {
    info = JSON.parse(await readFile(path.join(home, 'host-ready.json'), 'utf8'));
  } catch (error) {
    throw fail('HELPER_UNAVAILABLE', `读不到 host-ready.json（${textError(error)}）`);
  }
  const baseUrl = typeof info?.baseUrl === 'string' ? info.baseUrl.trim() : '';
  if (baseUrl.length === 0) throw fail('HELPER_UNAVAILABLE', 'host-ready.json 里没有 baseUrl');
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    token: typeof info.token === 'string' ? info.token : '',
  };
}

function postJson(baseUrl, body, token, timeoutMs = REQUEST_TIMEOUT_MS) {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    let request = null;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      fn(value);
    };
    const deadline = setTimeout(() => {
      finish(rejectPromise, fail('NATIVE_TIMEOUT', `电脑控制请求超时（${timeoutMs}ms）`));
      try { if (request !== null) request.destroy(); } catch { /* ignore */ }
    }, timeoutMs);
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const url = new URL(baseUrl + TOOL_PATH);
    request = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': payload.length,
        ...(token.length > 0 ? { 'x-dshm-token': token } : {}),
      },
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = JSON.parse(text); } catch { parsed = null; }
        if (parsed === null) {
          finish(rejectPromise, fail('NATIVE_IO', `HTTP ${response.statusCode} 响应不是 JSON`));
          return;
        }
        finish(resolvePromise, { status: response.statusCode, body: parsed });
      });
    });
    request.on('error', (error) => finish(rejectPromise, fail('NATIVE_IO', `电脑控制请求失败：${textError(error)}`)));
    request.end(payload);
  });
}

function waitBrowserCdp(timeoutMs = 5000) {
  const port = Number(process.env.DSHM_CDP_PORT || 9222);
  const deadline = Date.now() + timeoutMs;
  const probe = () => new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port });
    const done = (ok) => {
      try { sock.destroy(); } catch { /* ignore */ }
      resolve(ok);
    };
    sock.setTimeout(600, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
  return (async () => {
    while (Date.now() < deadline) {
      if (await probe()) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  })();
}

async function callHostToolRaw(tool, args) {
  const ready = await hostReady();
  const { status, body } = await postJson(ready.baseUrl, { tool, args: args ?? {} }, ready.token);
  if (status < 200 || status >= 300 || !body || typeof body !== 'object') {
    throw fail('NATIVE_IO', `电脑控制请求失败：HTTP ${status}`);
  }
  if (body.ok === true) return body.data ?? {};
  const code = typeof body.code === 'string' && body.code.length > 0 ? body.code : 'internal';
  const message = typeof body.message === 'string' && body.message.length > 0
    ? body.message
    : '电脑控制执行失败（宿主未给出原因）';
  throw fail(code.toUpperCase(), message);
}

/** 所有宿主桥调用串行化：电脑控制桥自身是单状态（最近截图/注入串行），避免并发互踩。 */
let hostTail = Promise.resolve();
function callHostTool(tool, args) {
  const next = hostTail.then(() => callHostToolRaw(tool, args));
  hostTail = next.catch(() => {});
  return next;
}

const appHandles = new Map();
const launchedApps = new Set();

function registerApp(app) {
  const handle = `ohos-${createHash('sha256').update(String(app.bundle_id)).digest('hex').slice(0, 16)}`;
  appHandles.set(handle, {
    name: String(app.name || app.bundle_id),
    bundle_id: String(app.bundle_id),
  });
  return handle;
}

function requireApp(handle) {
  const app = appHandles.get(String(handle ?? ''));
  if (app === undefined) {
    throw fail('APP_ACCESS_REQUIRED', '请先调用 getApp 选择应用并完成授权');
  }
  return app;
}

function isRunning(app) {
  return app.bundle_id === DESKTOP_BUNDLE || launchedApps.has(app.bundle_id);
}

function appResult(app, handle, running = isRunning(app)) {
  return {
    appHandle: handle,
    name: app.name,
    bundleId: app.bundle_id,
    running,
  };
}

function appAuthorization(app) {
  return {
    id: createHash('sha256').update(`dshm-ohos:${app.bundle_id}`).digest('hex'),
    name: app.name,
    persistable: true,
  };
}

function normalizeCatalog(data) {
  const list = Array.isArray(data?.apps) && data.apps.length > 0 ? data.apps : FALLBACK_APPS;
  const seen = new Set();
  const rows = [];
  for (const item of list) {
    const bundleId = typeof item?.bundle_id === 'string' ? item.bundle_id.trim() : '';
    if (bundleId.length === 0 || seen.has(bundleId)) continue;
    seen.add(bundleId);
    rows.push({
      name: typeof item?.name === 'string' && item.name.trim().length > 0 ? item.name.trim() : bundleId,
      bundle_id: bundleId,
      running: bundleId === DESKTOP_BUNDLE || item?.running === true || launchedApps.has(bundleId),
    });
  }
  if (!seen.has(DESKTOP_BUNDLE)) {
    rows.unshift({ name: 'HarmonyOS Desktop', bundle_id: DESKTOP_BUNDLE, running: true });
  }
  return rows;
}

async function loadAppCatalog() {
  const data = await callHostTool('computer_list_apps', {});
  return normalizeCatalog(data);
}

function resolveCatalogApp(selector, apps) {
  const raw = String(selector ?? '').trim();
  if (raw.length === 0) throw fail('INVALID_ARGUMENT', 'getApp selector must be non-empty');
  if (raw.toLowerCase() === 'null') throw fail('INVALID_ARGUMENT', 'getApp selector must not be null');
  const alias = APP_ALIASES.get(raw.toLowerCase());
  const wanted = alias ?? raw;
  const lower = wanted.toLowerCase();
  const found = apps.find((app) => app.bundle_id.toLowerCase() === lower)
    ?? apps.find((app) => app.name.toLowerCase() === lower)
    ?? apps.find((app) => app.bundle_id === raw || app.name === raw);
  if (found !== undefined) return found;
  // 允许用户/模型显式传已知 bundle id；是否允许拉起仍由宿主策略与授权弹窗把关。
  if (/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_-]+)+$/.test(raw)) {
    if (raw.startsWith('com.dshm.')) {
      throw fail('APP_ACCESS_DENIED', 'DSHM 自身应用不允许作为电脑控制目标');
    }
    return { name: raw, bundle_id: raw, running: false };
  }
  throw fail('INVALID_ARGUMENT', `未知应用选择器 "${raw}"；请先用 findApps/listApps 查询可发现应用`);
}

function windowRow(app, metrics) {
  return {
    windowId: DISPLAY_WINDOW_ID,
    appName: app?.name ?? 'HarmonyOS Desktop',
    title: 'HarmonyOS Display',
    bounds: { x: 0, y: 0, width: metrics.displayWidth, height: metrics.displayHeight },
    isOnScreen: true,
    onCurrentSpace: true,
  };
}

function validateWindowId(windowId) {
  if (windowId !== undefined && windowId !== null && windowId !== DISPLAY_WINDOW_ID) {
    throw fail('WINDOW_NOT_FOUND', `未知窗口 ${String(windowId)}；当前只有整屏虚拟窗口 "${DISPLAY_WINDOW_ID}"`);
  }
}

let metrics = null;

function metricsFromPayload(payload) {
  const capture = payload?.capture;
  const width = Number(capture?.width);
  const height = Number(capture?.height);
  const displayWidth = Number(capture?.display_width ?? payload?.display?.width ?? width);
  const displayHeight = Number(capture?.display_height ?? payload?.display?.height ?? height);
  if (!(displayWidth > 0 && displayHeight > 0)) {
    throw fail('SCREENSHOT_UNAVAILABLE', '宿主没有返回有效的显示尺寸');
  }
  metrics = {
    displayWidth,
    displayHeight,
    imageWidth: width > 0 ? width : displayWidth,
    imageHeight: height > 0 ? height : displayHeight,
  };
  return metrics;
}

async function ensureMetrics() {
  if (metrics !== null) return metrics;
  const payload = await callHostTool('computer_get_state', {
    include_screenshot: true,
    screenshot_format: 'png',
    skip_window_layout: true,
  });
  if (typeof payload?.screenshot_path !== 'string' || payload.screenshot_path.length === 0) {
    throw fail(
      payload?.screenshot_code ? String(payload.screenshot_code).toUpperCase() : 'SCREENSHOT_UNAVAILABLE',
      typeof payload?.screenshot === 'string' ? payload.screenshot : '无法获取当前屏幕尺寸',
    );
  }
  return metricsFromPayload(payload);
}

async function refreshGate() {
  if (metrics === null) return ensureMetrics();
  /*
   * 每次 getState 都走一次 computer_get_state 会多一次文件桥 window_layout 往返；
   * 这里改用纯状态读取（主进程探针，不拉起 helper），只做 enabled/双权限门禁。
   */
  const info = await callHostTool('computer_request_access', {});
  if (info?.enabled !== true) {
    throw fail('PERMISSION_NEEDED', '电脑控制未开启：请先在「设备与连接 → 本机电脑控制」打开开关');
  }
  if (info?.permission !== 'granted') {
    throw fail('PERMISSION_NEEDED', '电脑控制权限未就绪：请在系统设置开启「辅助操作」与「截屏」');
  }
  return metrics;
}

function requireCoordinates(params, method) {
  if (params?.elementId !== undefined || (params?.snapshotId !== undefined && params?.x === undefined && params?.fromX === undefined)) {
    throw fail('ACTION_UNAVAILABLE', `${method}: HarmonyOS 电脑控制没有无障碍树/元素索引，请改用截图坐标 [x, y]`);
  }
  const x = Number(params?.x);
  const y = Number(params?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw fail('INVALID_ARGUMENT', `${method} 需要截图像素坐标 {x, y}`);
  }
  return {
    x: Math.max(0, Math.trunc(x)),
    y: Math.max(0, Math.trunc(y)),
  };
}

function actionResult(data) {
  return {
    dispatched: data?.action_sent !== false,
    foregroundChanged: null,
  };
}

function buildGuidance() {
  const platformNotes = [
    'OpenHarmony / HarmonyOS PC: there is no accessibility tree; appLevelAccessibility is false.',
    'Windows are virtual full-display windows (windowId "1"); use window.getScreenshot() and screenshot-pixel coordinates for click, drag, scroll, and mouseMove.',
    'typeText and paste go to the currently focused control; paste replaces the clipboard.',
    'The DSHM computer-control switch and HarmonyOS Accessibility/Screen Capture permissions must be enabled by the user; tool errors explain when they are missing.',
    'Application discovery returns known curated apps plus the virtual desktop; getApp requests the user application grant, and element-based actions are unavailable.',
  ].join(' ');
  return COMMON_GUIDANCE.replace(PLATFORM_INPUT_NOTES, `${platformNotes} `);
}

function existingPathOrNull(file) {
  return typeof file === 'string' && file.trim().length > 0 ? file.trim() : null;
}

async function requestHostPermission(kind) {
  let info = null;
  try {
    info = await callHostTool('computer_request_access', {});
  } catch {
    // 即使 helper 还没拉起，仍写下 permission.request，下一次 helper 启动会消费。
  }
  /*
   * 已授权就不再写 permission.request：避免旧状态/重复调用反复拉起系统设置页。
   * 只有确缺该项权限时才落请求。
   */
  const permissions = info && typeof info.permissions === 'object' && info.permissions !== null
    ? info.permissions
    : null;
  const granted = permissions !== null && (kind === 'screenRecording'
    ? permissions.screenCapture === true
    : permissions.controlDevice === true);
  if (granted) return;
  await writePermissionRequest(kind);
}

async function handleNative(method, rawParams) {
  const params = rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams) ? rawParams : {};
  switch (method) {
    case 'getCapabilities': {
      let permissions = { accessibility: false, screenRecording: false };
      try {
        const info = await callHostTool('computer_request_access', {});
        permissions = {
          accessibility: info?.permissions?.controlDevice === true,
          screenRecording: info?.permissions?.screenCapture === true,
        };
      } catch {
        // 返回未授权状态，让模型先请用户开启电脑控制。
      }
      return { permissions, sessionLocked: false };
    }
    case 'permissionStatus':
      return permissionEnvelope();
    case 'requestPermission': {
      await requestHostPermission(params.permission);
      return permissionEnvelope();
    }
    case 'openPermissionSettings': {
      await requestHostPermission(params.permission);
      return { opened: true };
    }
    case 'applicationIcons':
      return {};
    case 'getHeldInputs':
    case 'releaseHeldInputs':
      return [];

    case 'listApps': {
      const apps = await loadAppCatalog();
      return apps.map((app) => ({
        id: app.bundle_id,
        identity: app.bundle_id,
        name: app.name,
        bundleId: app.bundle_id,
        isRunning: isRunning(app),
      }));
    }
    case 'findApps': {
      const query = params.query;
      if (typeof query === 'string' && query.length > 0 && query.trim().length === 0) {
        throw fail('INVALID_ARGUMENT', 'findApps 查询不能是全空白字符串');
      }
      const apps = await loadAppCatalog();
      let matches = apps;
      if (typeof query === 'string' && query.length > 0) {
        const needle = query.toLowerCase();
        matches = apps.filter((app) => app.name.toLowerCase().includes(needle)
          || app.bundle_id.toLowerCase().includes(needle));
        const max = Number.isFinite(Number(params.maxAppMatches)) ? Number(params.maxAppMatches) : 20;
        if (matches.length > max) {
          throw fail('TOO_MANY_MATCHES', `findApps 查询 "${query}" 匹配 ${matches.length} 个应用（上限 ${max}），请使用更精确的查询`);
        }
      }
      return matches.map((app) => ({
        id: app.bundle_id,
        identity: app.bundle_id,
        displayName: app.name,
        isRunning: isRunning(app),
      }));
    }
    case 'getApp': {
      const apps = await loadAppCatalog();
      const app = resolveCatalogApp(params.selector, apps);
      const handle = registerApp(app);
      return {
        ...appResult(app, handle),
        authorization: appAuthorization(app),
      };
    }
    case 'launchApp': {
      const app = requireApp(params.appHandle);
      if (app.bundle_id !== DESKTOP_BUNDLE) {
        await callHostTool('computer_get_state', {
          app_ref: { bundle_id: app.bundle_id, name: app.name },
          include_screenshot: false,
        });
        launchedApps.add(app.bundle_id);
        if (app.bundle_id === 'com.haitai.htbrowser') await waitBrowserCdp();
      }
      return appResult(app, params.appHandle, true);
    }
    case 'activate':
    case 'show': {
      const app = requireApp(params.appHandle);
      validateWindowId(params.windowId);
      if (app.bundle_id !== DESKTOP_BUNDLE) {
        await callHostTool('computer_get_state', {
          app_ref: { bundle_id: app.bundle_id, name: app.name },
          include_screenshot: false,
        });
        launchedApps.add(app.bundle_id);
        if (app.bundle_id === 'com.haitai.htbrowser') await waitBrowserCdp();
      }
      return method === 'activate'
        ? { dispatched: true, foregroundChanged: null, windowId: DISPLAY_WINDOW_ID }
        : { dispatched: true, windowId: DISPLAY_WINDOW_ID, foregroundChanged: null };
    }
    case 'listWindows': {
      const app = requireApp(params.appHandle);
      await refreshGate();
      return [windowRow(app, metrics)];
    }
    case 'getState': {
      const app = requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const current = await refreshGate();
      const selectedWindow = params.windowId ?? null;
      const tree = [
        `Visual mode: HarmonyOS / OpenHarmony has no accessibility tree.`,
        `Selected app: ${app.name} (${app.bundle_id}).`,
        `Window "${DISPLAY_WINDOW_ID}" covers the full display ${current.displayWidth}x${current.displayHeight}.`,
        'Observe with window.getScreenshot() and use screenshot-pixel coordinates for mouse and scroll actions.',
      ].join(' ');
      return {
        appHandle: params.appHandle,
        windowId: selectedWindow,
        focusedWindowId: DISPLAY_WINDOW_ID,
        snapshotId: `ohos-snapshot-${Date.now()}`,
        tree,
        windows: [windowRow(app, current)],
        truncated: false,
        hasUnreadableElements: true,
      };
    }
    case 'screenshot': {
      const app = requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const payload = await callHostTool('computer_get_state', {
        include_screenshot: true,
        screenshot_format: 'png',
        skip_window_layout: true,
      });
      const file = existingPathOrNull(payload?.screenshot_path);
      if (file === null || payload?.capture === undefined) {
        throw fail(
          payload?.screenshot_code ? String(payload.screenshot_code).toUpperCase() : 'SCREENSHOT_UNAVAILABLE',
          typeof payload?.screenshot === 'string' ? payload.screenshot : '截图失败：宿主没有返回截图路径',
        );
      }
      const capture = payload.capture;
      if (capture.mime_type !== undefined && capture.mime_type !== 'image/png') {
        throw fail('SCREENSHOT_UNAVAILABLE', `截图格式不是 PNG（得到 ${String(capture.mime_type)}）`);
      }
      const current = metricsFromPayload(payload);
      let bytes;
      try {
        bytes = await readFile(file);
      } catch (error) {
        throw fail('SCREENSHOT_UNAVAILABLE', `读取截图文件失败：${textError(error)}`);
      }
      if (bytes.length === 0 || bytes[0] !== 0x89 || bytes.subarray(1, 4).toString('ascii') !== 'PNG') {
        throw fail('SCREENSHOT_UNAVAILABLE', '截图文件不是有效 PNG');
      }
      const pixelWidth = Number(capture.width) || current.imageWidth;
      const pixelHeight = Number(capture.height) || current.imageHeight;
      if (!(pixelWidth > 0 && pixelHeight > 0)) {
        throw fail('SCREENSHOT_UNAVAILABLE', '截图缺少有效像素尺寸');
      }
      return {
        mimeType: 'image/png',
        data: bytes.toString('base64'),
        pixelWidth,
        pixelHeight,
        windowId: DISPLAY_WINDOW_ID,
        bounds: { x: 0, y: 0, width: current.displayWidth, height: current.displayHeight },
        coordinateSpace: 'window-pixels',
      };
    }
    case 'mouseMove': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const { x, y } = requireCoordinates(params, 'mouseMove');
      const data = await callHostTool('computer_click', {
        move_only: true,
        target: { x, y },
        coordinate_space: 'display',
      });
      return {
        dispatched: data?.action_sent !== false,
        foregroundChanged: null,
        hoverRoute: 'system-pointer',
        systemPointerMoved: true,
      };
    }
    case 'toggleMouse': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const direction = params.direction === 'up' ? 'up' : 'down';
      const data = await callHostTool('computer_click', {
        cua_toggle: direction,
        mouse_button: params.mouseButton ?? 'left',
      });
      return actionResult(data);
    }
    case 'click': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const { x, y } = requireCoordinates(params, 'click');
      const data = await callHostTool('computer_click', {
        target: { x, y },
        mouse_button: params.mouseButton ?? 'left',
        click_count: params.clickCount ?? 1,
        modifiers: params.modifiers ?? [],
        hold_ms: params.holdMs ?? 0,
        coordinate_space: 'display',
      });
      return actionResult(data);
    }
    case 'drag': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const fx = Number(params.fromX);
      const fy = Number(params.fromY);
      const tx = Number(params.toX);
      const ty = Number(params.toY);
      if (![fx, fy, tx, ty].every((v) => Number.isFinite(v))) {
        throw fail('INVALID_ARGUMENT', 'drag 需要 fromX/fromY/toX/toY 数值坐标');
      }
      const data = await callHostTool('computer_drag', {
        from_target: { x: fx, y: fy },
        to: { x: tx, y: ty },
        mouse_button: params.mouseButton ?? 'left',
        modifiers: params.modifiers ?? [],
        ...(params.durationMs === undefined ? {} : { duration_ms: params.durationMs }),
        ...(params.steps === undefined ? {} : { steps: params.steps }),
        coordinate_space: 'display',
      });
      return actionResult(data);
    }
    case 'scroll': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const { x, y } = requireCoordinates(params, 'scroll');
      const data = await callHostTool('computer_scroll', {
        target: { x, y },
        delta_lines_x: params.deltaLinesX ?? 0,
        delta_lines_y: params.deltaLinesY ?? 0,
        coordinate_space: 'display',
      });
      return actionResult(data);
    }
    case 'typeText': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const data = await callHostTool('computer_type', {
        text: String(params.text ?? ''),
        strategy: 'paste',
      });
      return actionResult(data);
    }
    case 'paste': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      if (params.format === 'html') {
        throw fail('UNSUPPORTED', 'HarmonyOS 电脑控制暂不支持 HTML 粘贴；请使用 text 格式');
      }
      const data = await callHostTool('computer_paste', { text: String(params.text ?? '') });
      return actionResult(data);
    }
    case 'pressKey': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const data = await callHostTool('computer_key', {
        cua_key: String(params.key ?? ''),
        modifiers: Array.isArray(params.modifiers) ? params.modifiers : [],
      });
      return actionResult(data);
    }
    case 'sendKeyEvent': {
      requireApp(params.appHandle);
      validateWindowId(params.windowId);
      const data = await callHostTool('computer_key', {
        cua_key: String(params.key ?? ''),
        key_direction: params.direction === 'up' ? 'up' : 'down',
      });
      return actionResult(data);
    }
    // 无障碍树相关 method：框架仍可能暴露在 schema 中，给出明确能力边界。
    case 'listActions':
    case 'performAction':
    case 'invoke':
    case 'setValue':
    case 'selectText':
      throw fail('ACTION_UNAVAILABLE', `${method}: HarmonyOS 电脑控制没有无障碍树/元素级动作，请改用截图坐标、键盘与粘贴`);
    case 'getActionSchema':
      throw fail('ACTION_UNAVAILABLE', 'HarmonyOS 电脑控制没有无障碍语义动作 schema');
    default:
      throw fail('UNSUPPORTED', `不支持的 Computer Use 原生方法：${String(method)}`);
  }
}

/** PassThrough JSONL channel implementing the NativeClient transport contract in-process. */
class LocalChannel {
  constructor() {
    this.stdin = new PassThrough();
    this.stdout = new PassThrough();
    this.buffer = '';
    this.seen = new Set();
    this.responded = new Set();
    this.cancelled = new Set();
    this.closing = false;
    this._closed = Promise.withResolvers();
    this._done = Promise.withResolvers();
    this.transportClosed = this._closed.promise;
    // NativeClient 读取 handle.done.then：这里必须是 Promise 本身，不是 withResolvers 句柄。
    this.done = this._done.promise;
    this.stdin.on('data', (chunk) => this.onData(chunk));
    this.stdin.on('end', () => this.close());
    this.stdin.on('error', () => {});
    this.stdout.on('error', () => {});
    this.transportClosed.catch(() => {});
    this.done.catch(() => {});
  }

  onData(chunk) {
    if (this.closing) return;
    this.buffer += chunk.toString('utf8');
    let newline = this.buffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      newline = this.buffer.indexOf('\n');
      if (line.length === 0) continue;
      let frame;
      try {
        frame = JSON.parse(line);
      } catch {
        this.replyError('unknown', 'NATIVE_PROTOCOL', '无效的 JSON 请求帧');
        continue;
      }
      if (frame && frame.type === 'cancel') {
        this.cancel(frame.id);
        continue;
      }
      if (frame && frame.type === 'dispatch') continue;
      if (!frame || typeof frame.id !== 'string' || typeof frame.method !== 'string') continue;
      this.dispatch(frame.id, frame.method, frame.params);
    }
  }

  dispatch(id, method, params) {
    this.seen.add(id);
    if (this.cancelled.has(id)) {
      this.replyError(id, 'NATIVE_CANCELLED', '操作已取消');
      return;
    }
    Promise.resolve()
      .then(() => handleNative(method, params))
      .then((result) => {
        if (this.cancelled.has(id)) {
          this.replyError(id, 'NATIVE_CANCELLED', '操作已取消');
          return;
        }
        this.replyResult(id, result);
      }, (error) => {
        if (this.cancelled.has(id)) {
          this.replyError(id, 'NATIVE_CANCELLED', '操作已取消');
          return;
        }
        const code = error && typeof error.code === 'string' && error.code.length > 0
          ? error.code
          : 'INTERNAL';
        const message = error && error.message !== undefined ? String(error.message) : String(error);
        this.replyError(id, code, message);
      });
  }

  cancel(id) {
    if (typeof id !== 'string' || id.length === 0) return;
    this.cancelled.add(id);
    /* 即使取消帧先于请求帧到达也要立即回执，避免官方 NativeClient 的 grace 计时
     * 把取消判成 NATIVE_CLEANUP（冷启动 getApp 曾因此误报）。 */
    if (!this.responded.has(id)) {
      this.replyError(id, 'NATIVE_CANCELLED', '操作已取消');
    }
  }

  writeFrame(frame) {
    if (this.closing || this.stdout.destroyed || !this.stdout.writable) return;
    try {
      this.stdout.write(`${JSON.stringify(frame)}\n`);
    } catch {
      // 通道已关闭：调用方会收到 NATIVE_EOF，按官方语义重新建连即可。
    }
  }

  replyResult(id, result) {
    if (this.responded.has(id)) return;
    this.responded.add(id);
    this.writeFrame({ id, result: result === undefined ? null : result });
  }

  replyError(id, code, message) {
    if (this.responded.has(id) && id !== 'unknown') return;
    if (id !== 'unknown') this.responded.add(id);
    this.writeFrame({ id, error: { code, message } });
  }

  close() {
    if (this.closing) return;
    this.closing = true;
    for (const id of this.seen) {
      if (!this.responded.has(id)) this.responded.add(id);
    }
    try { this.stdout.end(); } catch { /* ignore */ }
    try { this.stdin.end(); } catch { /* ignore */ }
    this._closed.resolve();
    this._done.resolve();
  }

  waitForClose() {
    return this.transportClosed;
  }
}

function apply(ctx, config) {
  if (!cuaSupported()) {
    ctx.logger?.info?.(`[${name}] 不注册 OpenHarmony CUA provider：当前非 PC/2in1 entry 形态`);
    console.log(`[${name}] 不注册 OpenHarmony CUA provider：当前非 PC/2in1 entry 形态`);
    return;
  }
  const backend = {
    helperPath: process.execPath,
    capabilities: CAPABILITIES,
    createChannel: () => new LocalChannel(),
    getGuidance: () => buildGuidance(),
    permissionParameters: (_method, permission) => ({ permission }),
    acceptsPidSelector: false,
    disposeNative: async () => {},
  };
  installCua(ctx, config, backend);
  const line = `[${name}] 已挂载：platform=${CAPABILITIES.platform} methods=${CAPABILITIES.methods.length} agentPreset=${String(config.agentPreset)}`;
  ctx.logger?.info?.(line);
  console.log(line);
}

export { Config, apply, inject, name };
