/**
 * `browser_*` 工具：模型可见的浏览器自动化入口。
 *
 * 【PC（desktop）】宿主经海泰浏览器内置的 Chrome DevTools Protocol（127.0.0.1:9222）直连驱动，
 * 与官方 HT Web Agent 使用同一条浏览器调试通路；不需要安装任何扩展，也不再弹出旧的桥接调试页。
 * 已按 HT Web Agent 1.x / 海泰浏览器 2.x 的动作集补齐：前进后退/刷新、查找、悬停、滚动、
 * 键盘按键/组合键、下拉选择、文本选择、HTML/等待、文件上传、JS 对话框、标签页新建/关闭、
 * 全页截图，以及按 selector/text/坐标点击与按 selector 输入（PC 专用工具见 apply 末尾）。
 * 浏览器拉起走 `/dshm-open-link`（优先显式拉起海泰浏览器），随后等 `/dshm-browser/status`
 * 的 `cdp.available=true` 再调用 `/dshm-browser/invoke`。
 *
 * 【手机 / 平板】使用应用内 ArkWeb 浏览器面（BrowserSurfaceHost + 宿主文件桥）。
 *
 * 【通道】与 `dshm-tool-python` 同款：走 `http://127.0.0.1:<port>/dshm-browser/*`
 * （端口 / token 取 `$DSHM_HOME/host-ready.json`——当前进程写出的权威值；插件不 require 宿主模块）。
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import http from 'node:http';
import { defineTool } from '@deepseek-ai/dsh-tools';

/** 插件名（与 package.json / pack-core 的清单同值）。 */
const name = 'dshm-tool-browser';

/** Cordis 注入声明：register 需要 tools 服务（与 dshm-tool-python 同因）。 */
const inject = ['tools'];

const DEFAULT_TIMEOUT_SEC = 30;
const MIN_TIMEOUT_SEC = 5;
const MAX_TIMEOUT_SEC = 120;

/**
 * 浏览器自动化在三端开放（2026-12-16；2026-12-20 起 PC 全面切到海泰 CDP）：
 *   PC（desktop）只走海泰浏览器内置 CDP（127.0.0.1:9222）；
 *   手机/平板只走应用内 ArkWeb 浏览器面（BrowserSurfaceHost + 宿主文件桥）。
 * DSHM_BROWSER_TOOLS=off 可整体关闭（诊断/回退）。
 */
export function browserToolsEnabled(env = process.env) {
  const mode = String(env.DSHM_BROWSER_TOOLS || '').trim().toLowerCase();
  if (mode === 'off') return false;
  return true;
}

/**
 * 浏览器截图工具默认开启（移动端 ArkWeb 用组件/窗口快照，PC 走 CDP Page.captureScreenshot）。
 * DSHM_BROWSER_SCREENSHOT=off 可关闭注册。
 */
export function browserScreenshotEnabled(env = process.env) {
  const mode = String(env.DSHM_BROWSER_SCREENSHOT || '').trim().toLowerCase();
  return mode !== 'off';
}

/**
 * 「拉起浏览器」后的就绪预算：`/dshm-open-link` 受理 ≈ 壳层立刻 startAbility/openLink，
 * 海泰浏览器冷启动并开放 CDP 通常 2~5s；PC 首次冷启动/恢复标签页可能更慢，45s 覆盖慢路径。
 * 轮询间隔 500ms（`/dshm-browser/status` 为本地只读端点，带 host token）。
 */
const LAUNCH_CONNECT_BUDGET_MS = 45000;
const LAUNCH_CONNECT_POLL_MS = 500;

/**
 * 拉起浏览器时**优先显式启动**的 bundle —— DSHM 扩展部署在其中的那个浏览器。
 *
 * 【为什么不能只靠系统默认】2026-10-17 真机实测：`openLink` 走系统默认浏览器
 * （本机 = `com.huawei.hmos.browser`），而扩展装在 `com.haitai.htbrowser` ⇒
 * 只走 openLink 会拉起"另一个浏览器"，扩展永远不回连。壳层因此优先 startAbility 拉起本 bundle，
 * 失败才回退 openLink（见 `entry/src/main/ets/system/OpenLinkBridge.ets`）。
 * 可用宿主环境变量覆盖（换浏览器时不必改代码）。
 */
const PREFERRED_BROWSER_BUNDLE = String(process.env.DSHM_BROWSER_BUNDLE || 'com.haitai.htbrowser');

/** 从 host-ready.json 取桥的 baseUrl 与 token；读不到就抛出可行动的错误。 */
async function bridgeEndpoint() {
  const home = String(process.env.DSHM_HOME ?? '').trim();
  if (home.length === 0) {
    throw new Error('browser 桥不可用：DSHM_HOME 未设置（宿主未按预期拉起？）');
  }
  let info;
  try {
    info = JSON.parse(await readFile(join(home, 'host-ready.json'), 'utf8'));
  } catch (error) {
    throw new Error(`browser 桥不可用：读不到 host-ready.json（${error instanceof Error ? error.message : String(error)}）`);
  }
  const baseUrl = typeof info.baseUrl === 'string' ? info.baseUrl : '';
  const token = typeof info.token === 'string' ? info.token : '';
  if (baseUrl.length === 0 || token.length === 0) {
    throw new Error('browser 桥不可用：host-ready.json 里没有 baseUrl/token（宿主尚在启动？稍后重试）');
  }
  return { baseUrl, token };
}

/** GET 一个 JSON 端点；只在传输层失败 / 非 2xx / 响应非 JSON 时抛错（与 python 插件同法）。 */
function getJson(urlString, timeoutMs) {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    const request = http.get(urlString, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (response.statusCode !== undefined && (response.statusCode < 200 || response.statusCode > 299)) {
          done(rejectPromise, new Error(`${response.statusCode} ${text.slice(0, 300)}`));
          return;
        }
        try {
          done(resolvePromise, JSON.parse(text));
        } catch {
          done(rejectPromise, new Error(`桥返回的不是 JSON：${text.slice(0, 300)}`));
        }
      });
    });
    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error('请求超时（宿主浏览器桥无响应）'));
    });
    request.on('error', (error) => done(rejectPromise, error));
  });
}

/** 超时归一到 [5,120]（与宿主端点 clamp 同口径）。 */
function clampTimeoutSec(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_TIMEOUT_SEC;
  return Math.min(MAX_TIMEOUT_SEC, Math.max(MIN_TIMEOUT_SEC, Math.round(seconds)));
}

function isDesktopForm(env = process.env) {
  return String(env.DSHM_DEVICE_FORM || '').trim().toLowerCase() === 'desktop';
}

/** 宿主浏览器桥是否已有可用后端：PC 只认海泰 CDP，移动端只认应用内 ArkWeb。 */
async function browserReady() {
  const { baseUrl, token } = await bridgeEndpoint();
  const raw = await getJson(`${baseUrl}/dshm-browser/status?token=${encodeURIComponent(token)}`, 5000);
  if (isDesktopForm()) return !!(raw.cdp && raw.cdp.available === true);
  return !!(raw.arkweb && raw.arkweb.available === true);
}


/**
 * 「浏览器没起时也能用」：没有扩展客户端 ⇒ 请求 ArkTS 壳层用 `openLink` 拉起浏览器，
 * 然后等扩展回连（浏览器的 MV3 service worker 一启动就会连回宿主桥）。
 *
 * 【为什么能拉起】`openLink` 是 ArkTS 的 UIAbilityContext API（登录外开授权页走的就是它，
 * 系统会"没有浏览器就启动默认浏览器"）；Host 的 Node 进程调不到 ⇒ 经 `/dshm-open-link`
 * 走文件队列到 `entry/.../system/OpenLinkBridge.ets`。请求-回执-超时全部如实返回。
 *
 * @param launchUrl 拉起浏览器时顺手打开的地址（navigate 用目标 URL，最自然）
 * @returns { connected, launched, launch } —— launched 只表示"壳层受理了 openLink"
 */
async function ensureClient(launchUrl, options = {}) {
  if (options.force !== true) {
    try {
      if (await browserReady()) {
        return { connected: true, launched: false, launch: null };
      }
    } catch (error) {
      // status 读不到不是致命：继续走拉起 + 轮询（可能宿主刚起）
    }
  }
  const { baseUrl, token } = await bridgeEndpoint();
  let launch = null;
  try {
    const requestUrl = `${baseUrl}/dshm-open-link?token=${encodeURIComponent(token)}`
      + `&url=${encodeURIComponent(launchUrl)}`
      + `&bundle=${encodeURIComponent(PREFERRED_BROWSER_BUNDLE)}&timeout=8`;
    launch = await getJson(requestUrl, 15000);
  } catch (error) {
    launch = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  const deadline = Date.now() + LAUNCH_CONNECT_BUDGET_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, LAUNCH_CONNECT_POLL_MS));
    try {
      if (await browserReady()) {
        return { connected: true, launched: true, launch };
      }
    } catch (error) {
      // 下一拍再试
    }
  }
  return { connected: false, launched: launch !== null && launch.ok === true, launch };
}

/** 读一次宿主浏览器桥状态（含扩展客户端与 ArkWeb 浏览器面心跳）。 */
async function browserStatusRaw(timeoutSec = 30) {
  const { baseUrl, token } = await bridgeEndpoint();
  return getJson(`${baseUrl}/dshm-browser/status?token=${encodeURIComponent(token)}`, (timeoutSec + 10) * 1000);
}

/** 调一次桥；返回 Bridge/ArkWeb 侧 result 原样 JSON。 */
async function invokeTool(tool, args, timeoutSec) {
  const desktop = isDesktopForm();
  /* PC（desktop）：宿主按海泰浏览器内置 CDP（127.0.0.1:9222）直连；
     移动端（phone/tablet）：走应用内 ArkWeb 浏览器面。 */
  if (!desktop) {
    const status = await browserStatusRaw(timeoutSec).catch(() => null);
    const arkweb = status && status.arkweb && typeof status.arkweb === 'object' ? status.arkweb : null;
    if (tool === 'screenshot' && arkweb && arkweb.mounted === true && arkweb.active !== true) {
      throw new Error('browser_screenshot：内置浏览器当前未显示（active=false）。请先用 browser_navigate 让浏览器面显示，或切回浏览器页后再截图。');
    }
    if (!(arkweb && arkweb.available === true)) {
      throw new Error(`${tool}：内置浏览器尚未就绪。请先调用 browser_navigate（传入目标网址）打开页面，再执行本操作。`);
    }
  }
  const { baseUrl, token } = await bridgeEndpoint();
  const path = `/dshm-browser/invoke?token=${encodeURIComponent(token)}`
    + `&tool=${encodeURIComponent(tool)}`
    + `&timeout=${encodeURIComponent(String(timeoutSec))}`
    + `&args=${encodeURIComponent(JSON.stringify(args || {}))}`;
  const raw = await getJson(baseUrl + path, (timeoutSec + 10) * 1000);
  if (raw.ok !== true) {
    throw new Error(`浏览器桥拒绝执行：${typeof raw.error === 'string' ? raw.error : JSON.stringify(raw)}`);
  }
  return raw.result;
}

/** 扩展内部失败也必须让工具调用失败，不能把 `{ok:false}` 包装成成功文本。 */
function assertInnerOk(tool, result) {
  if (result && result.ok === false) {
    throw new Error(`${tool}：${typeof result.error === 'string' ? result.error : JSON.stringify(result).slice(0, 500)}`);
  }
  return result;
}

/** 桥状态：PC 的海泰浏览器 CDP / 移动端 ArkWeb 浏览器面。 */
async function runStatus(args) {
  const timeoutSec = clampTimeoutSec(args.timeoutSec);
  const desktop = isDesktopForm();
  const { baseUrl, token } = await bridgeEndpoint();
  const raw = await getJson(`${baseUrl}/dshm-browser/status?token=${encodeURIComponent(token)}`, (timeoutSec + 10) * 1000);
  const arkweb = raw.arkweb && typeof raw.arkweb === 'object' ? raw.arkweb : null;
  const cdpRaw = raw.cdp && typeof raw.cdp === 'object' ? raw.cdp : null;
  const cdpReady = !!(cdpRaw && cdpRaw.available === true);
  const connectedCount = desktop
    ? (cdpReady ? 1 : 0)
    : (arkweb && arkweb.available === true ? 1 : 0);
  const browserLabel = String(cdpRaw && cdpRaw.browser ? cdpRaw.browser : 'Chromium')
    + (cdpRaw && cdpRaw.haitaiVersion ? `, Haitai ${String(cdpRaw.haitaiVersion)}` : '');
  const cdpDetail = cdpReady
    ? `cdp=ready(${browserLabel}, tabs=${Number(cdpRaw.pageCount) || 0})`
    : `cdp=unavailable${cdpRaw && cdpRaw.error ? ` reason=${String(cdpRaw.error).slice(0, 80)}` : ''}`;
  /* 只读查询：不会拉起浏览器。 */
  const screenshot = browserScreenshotEnabled()
    ? (arkweb && arkweb.available === true ? 'enabled(arkweb)' : 'enabled(opt-in)')
    : 'disabled';
  const screenshotLabel = desktop
    ? (browserScreenshotEnabled() ? 'enabled(cdp)' : 'disabled')
    : screenshot;
  const arkDetail = arkweb && arkweb.available === true
    ? `arkweb=${arkweb.active ? 'active' : 'ready'}`
      + `(mounted=${arkweb.mounted === true} ready=${arkweb.ready === true} active=${arkweb.active === true})`
      + `${arkweb.url ? ' ' + String(arkweb.url).slice(0, 120) : ''}`
    : `arkweb=unavailable(available=false mounted=${arkweb ? arkweb.mounted === true : false}`
      + ` ready=${arkweb ? arkweb.ready === true : false} active=${arkweb ? arkweb.active === true : false}`
      + `${arkweb && arkweb.statusReason ? ` reason=${arkweb.statusReason}` : ''})`;
  const detail = desktop
    ? `connected=${connectedCount}; ${cdpDetail}; screenshot=${screenshotLabel}`
    : `connected=${connectedCount}; ${arkDetail}; screenshot=${screenshotLabel}`;
  return {
    ok: raw.ok === true,
    connected: connectedCount,
    screenshot: screenshotLabel,
    detail,
  };
}

/**
 * 渲染：`output.render(args, value)` —— 框架**两个参数**都传（见 dsh-tools
 * `createSuccessResult`：`render(exec.arguments, value)`），返回的 content 必须是无损 JSON。
 * ⚠️ 2026-10-16 真机回归：本文件初版写成单参 `(value)`，实际收到的是 `args` ⇒
 * `value.detail === undefined` ⇒ 框架判 `output.render returned non-lossless JSON`
 * （`browser_status` 两次调用全炸，模型被迫转去翻文件系统）。
 */
function renderText(_args, value) {
  return [{ type: 'text', text: value.detail }];
}

const DETAIL_OUTPUT = {
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ok: { type: 'boolean', required: true },
      detail: { type: 'string', required: true },
    },
  },
  render: renderText,
};

/** PC 专用（海泰 CDP）动作工具的统一注册包装；移动端 ArkWeb 不暴露这些工具。 */
function registerCdpTool(ctx, spec) {
  const register = ctx.tools.register.bind(ctx.tools);
  register(defineTool({
    name: spec.name,
    description: spec.description,
    parameters: {
      ...(spec.parameters || {}),
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: DETAIL_OUTPUT,
    async execute(args) {
      const input = args && typeof args === 'object' ? args : {};
      const timeoutSec = clampTimeoutSec(input.timeoutSec);
      const payload = spec.buildArgs ? spec.buildArgs(input) : {};
      const result = await invokeTool(spec.backend, payload, timeoutSec);
      assertInnerOk(spec.name, result);
      return { ok: true, detail: JSON.stringify(result).slice(0, spec.limit || 4000) };
    },
  }));
}

function apply(ctx) {
  if (!browserToolsEnabled()) {
    console.log(`[${name}] 不注册浏览器工具：DSHM_BROWSER_TOOLS=off`);
    return;
  }
  ctx.tools.register(defineTool({
    name: 'browser_status',
    description: 'Check available browser automation: on PC it uses Haitai browser over its local CDP endpoint '
      + '(127.0.0.1:9222); on phone/tablet it uses the in-app ArkWeb browser surface. '
      + 'Read-only: never launches or opens a browser.',
    parameters: {
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          connected: { type: 'integer', required: true },
          screenshot: { type: 'string', required: true },
          detail: { type: 'string', required: true },
        },
      },
      render: renderText,
    },
    async execute(args) {
      return runStatus(args);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'browser_navigate',
    description: 'Navigate the browser to a URL. On PC it drives Haitai browser over its local CDP endpoint '
      + '(127.0.0.1:9222); on phone/tablet it opens the page in DSHM\'s in-app ArkWeb browser surface. '
      + 'Fails with an actionable message when no browser is available.',
    parameters: {
      url: { type: 'string', description: 'Absolute URL to open (https://...).' },
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          detail: { type: 'string', required: true },
        },
      },
      render: renderText,
    },
    async execute(args) {
      const url = typeof args.url === 'string' ? args.url : '';
      if (!/^https?:\/\//.test(url)) throw new Error('browser_navigate：url 必须是 http(s) 绝对地址');
      const timeoutSec = clampTimeoutSec(args.timeoutSec);
      let result;
      try {
        result = await invokeTool('navigate', { url }, timeoutSec);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!isDesktopForm()) throw error;
        /* PC 兜底：海泰浏览器 CDP 未就绪时尝试拉起海泰浏览器，等待 CDP 可用后重试。 */
        const ensured = await ensureClient(url);
        if (!ensured.connected) {
          const launchNote = ensured.launched
            ? '已受理启动海泰浏览器'
            : `拉起海泰浏览器未成功（${(ensured.launch && ensured.launch.error) || '未知原因'}）`;
          throw new Error(`browser_navigate：海泰浏览器未连接或无法启动（${message}；${launchNote}）`);
        }
        result = await invokeTool('navigate', { url }, timeoutSec);
      }
      return { ok: true, detail: JSON.stringify(result).slice(0, 2000) };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'browser_tree',
    description: 'Read the interactive element tree (ref ids, roles, names) of the currently targeted browser page. '
      + 'Use the returned ref ids with browser_click.',
    parameters: {
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          tree: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.tree }],
    },
    async execute(args) {
      const result = await invokeTool('get_tree', {}, clampTimeoutSec(args.timeoutSec));
      assertInnerOk('browser_tree', result);
      const tree = result && typeof result.tree === 'string' ? result.tree : JSON.stringify(result);
      return { ok: true, tree: tree.slice(0, 30000) };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'browser_click',
    description: 'Click an element in the targeted browser page. On PC (Haitai CDP) you can target it by ref id '
      + 'from browser_tree, CSS selector, visible text, or viewport x/y coordinates; on mobile ArkWeb only ref is supported.',
    parameters: {
      ref: { type: 'string', description: 'Element ref id from browser_tree (e.g. ref_3).' },
      selector: { type: 'string', description: 'CSS selector (PC Haitai CDP).' },
      text: { type: 'string', description: 'Visible text to match (PC Haitai CDP).' },
      x: { type: 'number', description: 'Viewport x coordinate, used with y (PC Haitai CDP).' },
      y: { type: 'number', description: 'Viewport y coordinate, used with x (PC Haitai CDP).' },
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          detail: { type: 'string', required: true },
        },
      },
      render: renderText,
    },
    async execute(args) {
      const ref = typeof args.ref === 'string' ? args.ref : '';
      const selector = typeof args.selector === 'string' ? args.selector : '';
      const text = typeof args.text === 'string' ? args.text : '';
      const x = Number(args.x);
      const y = Number(args.y);
      const hasPoint = Number.isFinite(x) && Number.isFinite(y)
        && String(args.x ?? '').trim() !== '' && String(args.y ?? '').trim() !== '';
      if (!ref && !selector && !text && !hasPoint) {
        throw new Error('browser_click：ref、selector、text 或 x/y 坐标至少提供一个');
      }
      const payload = {};
      if (ref) payload.ref = ref;
      if (selector) payload.selector = selector;
      if (text) payload.text = text;
      if (hasPoint) { payload.x = x; payload.y = y; }
      const result = await invokeTool('click', payload, clampTimeoutSec(args.timeoutSec));
      assertInnerOk('browser_click', result);
      return { ok: true, detail: JSON.stringify(result).slice(0, 2000) };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'browser_text',
    description: 'Get the visible text of the targeted browser page (useful to read search results / articles).',
    parameters: {
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          text: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    async execute(args) {
      const result = await invokeTool('get_text', {}, clampTimeoutSec(args.timeoutSec));
      assertInnerOk('browser_text', result);
      const text = result && typeof result.text === 'string' ? result.text : JSON.stringify(result);
      return { ok: true, text: text.slice(0, 20000) };
    },
  }));

  if (browserScreenshotEnabled()) {
    ctx.tools.register(defineTool({
      name: 'browser_screenshot',
      description: 'Capture a PNG screenshot of the targeted browser page and save it under the app home '
        + '(returns the absolute path). Only available when the configured browser kernel supports it.',
      parameters: {
        fullPage: { type: 'boolean', description: 'Capture the full scrollable page instead of just the viewport (PC Haitai CDP).' },
        timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            detail: { type: 'string', required: true },
          },
        },
        render: renderText,
      },
      async execute(args) {
        const result = await invokeTool('screenshot', { fullPage: args.fullPage === true }, clampTimeoutSec(args.timeoutSec));
        assertInnerOk('browser_screenshot', result);
        if (result && typeof result.path === 'string' && result.path.length > 0) {
          const size = typeof result.bytes === 'number' ? `（${result.bytes} B）` : '';
          return { ok: true, detail: `已保存截图：${result.path}${size}` };
        }
        const base64 = result && typeof result.base64 === 'string' ? result.base64 : '';
        if (base64.length === 0) throw new Error('browser_screenshot：浏览器面没有返回图像数据');
        const bytes = Buffer.from(base64, 'base64');
        const home = String(process.env.DSHM_HOME || '').trim();
        if (home.length === 0) throw new Error('DSHM_HOME 未设置（宿主未按预期拉起？）');
        const dir = join(home, 'screenshots');
        await mkdir(dir, { recursive: true });
        const file = join(dir, `browser-${Date.now()}.png`);
        await writeFile(file, bytes);
        return { ok: true, detail: `已保存截图：${file}（${bytes.length} B）` };
      },
    }));
  }

  ctx.tools.register(defineTool({
    name: 'browser_type',
    description: 'Set the value of a textbox (input/textarea/contenteditable) identified by a ref id from browser_tree '
      + '(or a CSS selector on PC Haitai CDP), dispatching input/change events so framework forms react. '
      + 'Set submit=true on PC to press Enter after typing.',
    parameters: {
      ref: { type: 'string', description: 'Element ref id from browser_tree (e.g. ref_3).' },
      selector: { type: 'string', description: 'CSS selector (PC Haitai CDP).' },
      text: { type: 'string', description: 'Text to set.' },
      submit: { type: 'boolean', description: 'Press Enter after typing (PC Haitai CDP).' },
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          detail: { type: 'string', required: true },
        },
      },
      render: renderText,
    },
    async execute(args) {
      const ref = typeof args.ref === 'string' ? args.ref : '';
      const selector = typeof args.selector === 'string' ? args.selector : '';
      if (!ref && !selector) throw new Error('browser_type：ref 或 selector 至少提供一个');
      const text = typeof args.text === 'string' ? args.text : String(args.text ?? '');
      const payload = { text, submit: args.submit === true };
      if (ref) payload.ref = ref;
      if (selector) payload.selector = selector;
      const result = await invokeTool('type', payload, clampTimeoutSec(args.timeoutSec));
      assertInnerOk('browser_type', result);
      return { ok: true, detail: JSON.stringify(result).slice(0, 2000) };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'browser_tabs',
    description: 'List the browser tabs (id/title/url/active). Use browser_tab_select to switch the target tab.',
    parameters: {
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          detail: { type: 'string', required: true },
        },
      },
      render: renderText,
    },
    async execute(args) {
      const result = await invokeTool('tabs', {}, clampTimeoutSec(args.timeoutSec));
      return { ok: true, detail: JSON.stringify(result).slice(0, 20000) };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'browser_tab_select',
    description: 'Select a browser tab by id (from browser_tabs): activate it and use it for subsequent tools.',
    parameters: {
      tabId: { type: 'number', description: 'Tab id from browser_tabs.' },
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          detail: { type: 'string', required: true },
        },
      },
      render: renderText,
    },
    async execute(args) {
      const tabId = Number(args.tabId);
      if (!Number.isFinite(tabId)) throw new Error('browser_tab_select：tabId 必须是数字');
      const result = await invokeTool('select_tab', { tabId }, clampTimeoutSec(args.timeoutSec));
      assertInnerOk('browser_tab_select', result);
      if (!result || result.active !== true) {
        throw new Error('browser_tab_select：标签页没有成功切到前台');
      }
      return { ok: true, detail: JSON.stringify(result).slice(0, 2000) };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'browser_network',
    description: 'Read recent resource-timing entries of the targeted page (URL, initiator type, duration, transferSize). '
      + 'Useful to see which requests a page made (XHR/fetch/images/scripts).',
    parameters: {
      timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          detail: { type: 'string', required: true },
        },
      },
      render: renderText,
    },
    async execute(args) {
      const result = await invokeTool('network', {}, clampTimeoutSec(args.timeoutSec));
      return { ok: true, detail: JSON.stringify(result).slice(0, 20000) };
    },
  }));

  if (isDesktopForm()) {
    /* ── HT Web Agent 1.x 动作集对等：PC 海泰 CDP 专用工具 ───────────────── */
    registerCdpTool(ctx, {
      name: 'browser_back',
      backend: 'back',
      description: 'Go back to the previous page in browser history (PC Haitai CDP).',
    });
    registerCdpTool(ctx, {
      name: 'browser_forward',
      backend: 'forward',
      description: 'Go forward in browser history (PC Haitai CDP).',
    });
    registerCdpTool(ctx, {
      name: 'browser_reload',
      backend: 'reload',
      description: 'Reload the current page and wait for it to finish loading (PC Haitai CDP).',
      parameters: {
        ignoreCache: { type: 'boolean', description: 'Bypass the HTTP cache while reloading.' },
      },
      buildArgs: (a) => ({ ignoreCache: a.ignoreCache === true }),
    });
    registerCdpTool(ctx, {
      name: 'browser_find',
      backend: 'find',
      description: 'Find visible interactive elements on the current page by text/query, ARIA role and/or CSS selector; '
        + 'returns fresh ref ids usable with browser_click (PC Haitai CDP).',
      parameters: {
        query: { type: 'string', description: 'Text or accessible name to search for.' },
        role: { type: 'string', description: 'Optional ARIA role filter, e.g. button, link, textbox.' },
        selector: { type: 'string', description: 'Optional CSS selector to restrict candidates.' },
        limit: { type: 'number', description: 'Maximum results (default 20, max 100).' },
      },
      buildArgs: (a) => {
        const query = typeof a.query === 'string' ? a.query : '';
        const role = typeof a.role === 'string' ? a.role : '';
        const selector = typeof a.selector === 'string' ? a.selector : '';
        if (!query && !role && !selector) throw new Error('browser_find：query、role 或 selector 至少提供一个');
        return { query, role, selector, limit: Number(a.limit) || 20 };
      },
      limit: 12000,
    });
    registerCdpTool(ctx, {
      name: 'browser_hover',
      backend: 'hover',
      description: 'Move the mouse over an element (ref from browser_tree, CSS selector, or visible text) to trigger hover menus/tooltips (PC Haitai CDP).',
      parameters: {
        ref: { type: 'string', description: 'Element ref id from browser_tree.' },
        selector: { type: 'string', description: 'CSS selector.' },
        text: { type: 'string', description: 'Visible text to match.' },
      },
      buildArgs: (a) => {
        const ref = typeof a.ref === 'string' ? a.ref : '';
        const selector = typeof a.selector === 'string' ? a.selector : '';
        const text = typeof a.text === 'string' ? a.text : '';
        if (!ref && !selector && !text) throw new Error('browser_hover：ref、selector 或 text 至少提供一个');
        return { ref, selector, text };
      },
    });
    registerCdpTool(ctx, {
      name: 'browser_scroll',
      backend: 'scroll',
      description: 'Scroll the page or a scrollable element (ref/selector) up, down, left, right, to top, or to bottom (PC Haitai CDP).',
      parameters: {
        direction: { type: 'string', enum: ['up', 'down', 'left', 'right', 'top', 'bottom'], description: 'Scroll direction (default down).' },
        amount: { type: 'number', description: 'Pixels to scroll; omitted means one viewport.' },
        ratio: { type: 'number', description: 'Fraction of viewport to scroll when amount is omitted (default 1).' },
        selector: { type: 'string', description: 'CSS selector of a scrollable element.' },
        ref: { type: 'string', description: 'Ref id of a scrollable element.' },
      },
      buildArgs: (a) => {
        const out = { direction: typeof a.direction === 'string' ? a.direction : 'down' };
        if (a.amount !== undefined && a.amount !== null) out.amount = Number(a.amount);
        if (a.ratio !== undefined && a.ratio !== null) out.ratio = Number(a.ratio);
        if (typeof a.selector === 'string' && a.selector) out.selector = a.selector;
        if (typeof a.ref === 'string' && a.ref) out.ref = a.ref;
        return out;
      },
    });
    registerCdpTool(ctx, {
      name: 'browser_press',
      backend: 'press',
      description: 'Send a keyboard key or combination such as Enter, Escape, Tab, ArrowDown, PageDown or Control+a to the page (PC Haitai CDP).',
      parameters: {
        key: { type: 'string', description: 'Key name or combo, e.g. Enter, Escape, Control+a.' },
        keys: { type: 'array', items: { type: 'string' }, description: 'Optional sequence of keys to press in order.' },
      },
      buildArgs: (a) => {
        if (Array.isArray(a.keys) && a.keys.length > 0) return { keys: a.keys.map((k) => String(k)) };
        const key = typeof a.key === 'string' ? a.key : '';
        if (!key) throw new Error('browser_press：key 或 keys 不能为空');
        return { key };
      },
    });
    registerCdpTool(ctx, {
      name: 'browser_select',
      backend: 'select',
      description: 'Select one or more options in a <select> dropdown by value or label (PC Haitai CDP).',
      parameters: {
        ref: { type: 'string', description: 'Select element ref id from browser_tree.' },
        selector: { type: 'string', description: 'CSS selector of the select element.' },
        value: { type: 'string', description: 'Option value or label to select.' },
        values: { type: 'array', items: { type: 'string' }, description: 'Multiple option values or labels to select.' },
      },
      buildArgs: (a) => {
        const ref = typeof a.ref === 'string' ? a.ref : '';
        const selector = typeof a.selector === 'string' ? a.selector : '';
        if (!ref && !selector) throw new Error('browser_select：ref 或 selector 至少提供一个');
        const values = Array.isArray(a.values) ? a.values.map((v) => String(v)) : undefined;
        const value = a.value === undefined || a.value === null ? '' : String(a.value);
        if ((!values || values.length === 0) && !value) throw new Error('browser_select：value 或 values 不能为空');
        return { ref, selector, ...(values ? { values } : { value }) };
      },
    });
    registerCdpTool(ctx, {
      name: 'browser_select_text',
      backend: 'select_text',
      description: 'Programmatically select text within the page or a target element (ref/selector) (PC Haitai CDP).',
      parameters: {
        text: { type: 'string', description: 'Text to select; omit to select all text in the target.' },
        ref: { type: 'string', description: 'Element ref id from browser_tree.' },
        selector: { type: 'string', description: 'CSS selector of the target element.' },
      },
      buildArgs: (a) => {
        const ref = typeof a.ref === 'string' ? a.ref : '';
        const selector = typeof a.selector === 'string' ? a.selector : '';
        const text = typeof a.text === 'string' ? a.text : '';
        return { ref, selector, text };
      },
    });
    registerCdpTool(ctx, {
      name: 'browser_wait',
      backend: 'wait',
      description: 'Wait for a number of milliseconds, or poll until a CSS selector exists / page text appears / URL contains a substring (PC Haitai CDP).',
      parameters: {
        ms: { type: 'number', description: 'Wait duration / timeout budget in milliseconds.' },
        selector: { type: 'string', description: 'Wait until this CSS selector matches an element.' },
        text: { type: 'string', description: 'Wait until the page body text contains this string.' },
        urlIncludes: { type: 'string', description: 'Wait until the page URL contains this substring.' },
      },
      buildArgs: (a) => {
        const out = {};
        if (a.ms !== undefined && a.ms !== null) out.ms = Number(a.ms);
        for (const k of ['selector', 'text', 'urlIncludes']) {
          if (typeof a[k] === 'string' && a[k]) out[k] = a[k];
        }
        return out;
      },
    });
    registerCdpTool(ctx, {
      name: 'browser_upload',
      backend: 'upload',
      description: 'Attach local file paths to an <input type="file"> element (directly or inside the element given by ref/selector) (PC Haitai CDP).',
      parameters: {
        files: { type: 'array', items: { type: 'string' }, required: true, description: 'Absolute local file paths to upload.' },
        ref: { type: 'string', description: 'Element ref id from browser_tree.' },
        selector: { type: 'string', description: 'CSS selector of the file input or its container.' },
      },
      buildArgs: (a) => {
        const raw = Array.isArray(a.files) ? a.files : (typeof a.files === 'string' ? [a.files] : []);
        const files = raw.map((f) => String(f)).filter((f) => f.trim().length > 0);
        if (files.length === 0) throw new Error('browser_upload：files 不能为空');
        const out = { files };
        if (typeof a.ref === 'string' && a.ref) out.ref = a.ref;
        if (typeof a.selector === 'string' && a.selector) out.selector = a.selector;
        return out;
      },
    });
    registerCdpTool(ctx, {
      name: 'browser_dialog',
      backend: 'dialog',
      description: 'Accept or dismiss the currently open JavaScript alert/confirm/prompt dialog (PC Haitai CDP).',
      parameters: {
        accept: { type: 'boolean', description: 'true to accept, false to dismiss (default true).' },
        promptText: { type: 'string', description: 'Text to enter for a prompt dialog.' },
      },
      buildArgs: (a) => {
        const out = { accept: a.accept !== false };
        if (typeof a.promptText === 'string') out.promptText = a.promptText;
        return out;
      },
    });
    registerCdpTool(ctx, {
      name: 'browser_tab_new',
      backend: 'tab_new',
      description: 'Open a new browser tab, optionally at a URL, and make it the active target (PC Haitai CDP).',
      parameters: {
        url: { type: 'string', description: 'Optional http(s) URL to open; defaults to about:blank.' },
      },
      buildArgs: (a) => {
        const url = typeof a.url === 'string' ? a.url.trim() : '';
        if (url && !/^https?:\/\//i.test(url)) throw new Error('browser_tab_new：url 必须是 http(s) 绝对地址');
        return url ? { url } : {};
      },
      limit: 4000,
    });
    registerCdpTool(ctx, {
      name: 'browser_tab_close',
      backend: 'tab_close',
      description: 'Close a browser tab by id (or the active tab if tabId is omitted); the last remaining tab is kept open (PC Haitai CDP).',
      parameters: {
        tabId: { type: 'number', description: 'Tab id from browser_tabs.' },
      },
      buildArgs: (a) => {
        const tabId = Number(a.tabId);
        return Number.isFinite(tabId) ? { tabId } : {};
      },
    });
    ctx.tools.register(defineTool({
      name: 'browser_html',
      description: 'Get the outer HTML of the page or an element matched by a CSS selector (PC Haitai CDP).',
      parameters: {
        selector: { type: 'string', description: 'Optional CSS selector; defaults to the whole document.' },
        timeoutSec: { type: 'number', description: 'Timeout seconds (default 30, clamped 5..120).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            html: { type: 'string', required: true },
          },
        },
        render: (_args, value) => [{ type: 'text', text: value.html }],
      },
      async execute(args) {
        const selector = typeof args.selector === 'string' ? args.selector : '';
        const result = await invokeTool('get_html', { selector }, clampTimeoutSec(args.timeoutSec));
        assertInnerOk('browser_html', result);
        const html = result && typeof result.html === 'string' ? result.html : JSON.stringify(result);
        return { ok: true, html: html.slice(0, 120000) };
      },
    }));
    registerCdpTool(ctx, {
      name: 'browser_eval',
      backend: 'cdp_eval',
      description: 'Evaluate a JavaScript expression in the current page and return its value (PC Haitai CDP). '
        + 'Use browser_* actions for normal interaction; this is an escape hatch for reading page state.',
      parameters: {
        expression: { type: 'string', required: true, description: 'JavaScript expression to evaluate.' },
      },
      buildArgs: (a) => {
        const expression = typeof a.expression === 'string' ? a.expression : '';
        if (!expression) throw new Error('browser_eval：expression 不能为空');
        return { expression };
      },
      limit: 20000,
    });
  }
}

export { apply, inject, name };
