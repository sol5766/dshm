/**
 * `browser_*` 工具：模型可见的浏览器自动化入口。
 *
 * 【PC（desktop）】宿主经海泰浏览器内置的 Chrome DevTools Protocol（127.0.0.1:9222）直连驱动，
 * 与官方 HT Web Agent 使用同一条浏览器调试通路；不需要安装任何扩展，也不再弹出旧的桥接调试页。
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
 * 海泰浏览器冷启动并开放 CDP 通常 2~5s；15s 覆盖首次冷启动的慢路径。
 * 轮询间隔 1s（`/dshm-browser/status` 为本地只读端点，带 host token）。
 */
const LAUNCH_CONNECT_BUDGET_MS = 15000;
const LAUNCH_CONNECT_POLL_MS = 1000;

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
  const cdpDetail = cdpReady
    ? `cdp=ready(${String(cdpRaw.browser || 'Chromium')}, tabs=${Number(cdpRaw.pageCount) || 0})`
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
    description: 'Click an element in the targeted browser page by its ref id from browser_tree.',
    parameters: {
      ref: { type: 'string', description: 'Element ref id from browser_tree (e.g. ref_3).' },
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
      if (ref.length === 0) throw new Error('browser_click：ref 不能为空');
      const result = await invokeTool('click', { ref }, clampTimeoutSec(args.timeoutSec));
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
        const result = await invokeTool('screenshot', {}, clampTimeoutSec(args.timeoutSec));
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
    description: 'Set the value of a textbox (input/textarea/contenteditable) identified by a ref id from browser_tree, '
      + 'dispatching input/change events so framework forms react.',
    parameters: {
      ref: { type: 'string', description: 'Element ref id from browser_tree (e.g. ref_3).' },
      text: { type: 'string', description: 'Text to set.' },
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
      if (ref.length === 0) throw new Error('browser_type：ref 不能为空');
      const text = typeof args.text === 'string' ? args.text : String(args.text ?? '');
      const result = await invokeTool('type', { ref, text }, clampTimeoutSec(args.timeoutSec));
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
}

export { apply, inject, name };
