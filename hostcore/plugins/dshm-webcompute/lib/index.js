/**
 * dshm-webcompute — ArkWeb 计算视图的宿主侧。
 *
 * ── 要解决什么 ──────────────────────────────────────────────────────────────
 * DSHM 的 Node 是 `--jitless` 的（不申请 JIT 权限），所以 agent 在 Node 里跑
 * 纯 JS 数值代码很慢。ArkWeb 的渲染进程有自己的、系统提供的 JIT；本插件把
 * agent 代码送进一个**独立的计算 WebView**执行，JS 在那边是 JIT 的。
 *
 * ── 通道（为什么这么建）────────────────────────────────────────────────────
 * 计算视图加载本插件自己起的 loopback HTTP 页面（127.0.0.2，随机端口）：
 *   GET  /page?token=...    返回计算页（CSP 禁网、禁 cookie 依赖）
 *   GET  /next?token=...    长轮询取任务（20s，无任务 204）
 *   POST /result?token=...  回传 console / 完成值
 *   GET  /status            只读探针（无需 token）
 * 计算页自己轮询、执行、回传；**ArkTS 侧只负责把这个 URL 放进一个 1x1 的
 * Web 组件**，不需要 runJavaScript、javaScriptProxy 或 ArkTS 侧 HTTP。
 * 因此跨端只有一份协议，宿主侧可以在这台 Linux 上完整测试。
 *
 * ── 边界 ────────────────────────────────────────────────────────────────────
 * · 计算页是 127.0.0.2 的独立 origin；CSP 禁止网络与外链，不共享 127.0.0.1
 *   上 DSH UI 的 cookie。它是便利边界，不是敌意代码沙箱（与 ohnum 的 vm 同级）。
 * · 每个任务在 Blob Worker 里执行；超时会 terminate。纯数值计算在 Worker 里
 *   没有问题；需要 DOM/Canvas 的媒体路径是后续独立入口。
 * · 一次只跑一个任务；页面崩溃/重载时任务超时失败，下一次轮询恢复。
 * · `superfast_js` 的契约与 ohlab 的 `browser_run` 对齐：
 *   { output, completion, truncated, duration_ms, engine }。
 */
import { defineTool } from '@deepseek-ai/dsh-tools';
import { createWebComputeService } from './server.mjs';

export const name = 'dshm-webcompute';
export const inject = ['tools'];

const DEFAULT_TIMEOUT_MS = 30_000;
const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 120_000;

const DESCRIPTION = [
  'Run JavaScript in the app\'s JIT-enabled ArkWeb view and return its console output and completion value. Prefer it for compute-heavy code: loops and numeric work are much faster here than in the jitless Node host.',
  'The page is an isolated loopback document with no external network access and no cookies; this is a convenience boundary for trusted agent code, not a hostile-code sandbox.',
  '`code` is an async function body: top-level `await` works, `return` sets the completion value, and `console.log/info/warn/error` output is captured.',
  'Output is capped at 64K characters and the completion at 4K; typed arrays are summarized. A runaway synchronous loop is terminated at `timeout_ms` and fails the call.',
  'For binary data use the provided `readFile(path)` and `writeFile(path, bytes)` helpers instead of console output: paths must be under the workspace (Download/<bundle>) or DSHM_HOME. Image decode/encode (for example PNG to JPEG with OffscreenCanvas) belongs in the worker and should return only sizes and metadata.',
  'To use a library, do not ask the user to vendor it: download the minified bundle with the host-side `web_fetch` tool into the workspace, then `readFile()` it in `code` and evaluate it with `new AsyncFunction(...)` (or `eval`). Direct `fetch` and `importScripts` to a CDN fail because the page CSP is `connect-src \'self\'`. Pin the URL, verify a SHA-256 before running, and treat the bundle as untrusted — it executes with this page origin and token. For large or binary downloads prefer a host-side download path, since `web_fetch` is text-oriented and may cap the response.',
].join(' ');

function timeoutOf(value) {
  if (value === undefined || value === null) {
    return DEFAULT_TIMEOUT_MS;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new Error('superfast_js: `timeout_ms` must be a finite number');
  }
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.trunc(n)));
}

/** 注册 superfast_js；服务在激活时启动，随插件卸载关闭。 */
export function apply(ctx, config) {
  const home = String(process.env.DSHM_HOME ?? '').trim();
  if (home.length === 0) {
    console.error(`[${name}] 未设置 DSHM_HOME，superfast_js 不注册（宿主未按预期拉起？）`);
    return;
  }

  const service = createWebComputeService({ homeDir: home });
  // 页面在应用启动后由 ArkTS 的 1x1 Web 组件加载；服务先起好，URL 落盘。
  service.start().catch((err) => {
    console.error(`[${name}] 计算页服务启动失败：${err instanceof Error ? err.message : String(err)}`);
  });
  ctx.effect(() => () => {
    service.close().catch(() => {});
  });

  ctx.tools.register(defineTool({
    name: 'superfast_js',
    description: DESCRIPTION,
    parameters: {
      code: {
        type: 'string',
        description: 'Async function body. `await` and `return` are allowed. Example: `const a = new Float64Array(1 << 20).fill(1.5); let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; console.log("sum", s); return { sum: s }`.',
      },
      timeout_ms: {
        type: 'number',
        description: 'Wall-clock limit in milliseconds, 100-120000. Defaults to 30000; the worker is terminated when it expires.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          output: { type: 'string', required: true },
          completion: { type: 'string', required: true },
          truncated: { type: 'boolean', required: true },
          duration_ms: { type: 'number', required: true },
          engine: { type: 'string', required: true },
        },
      },
      /*
       * defineTool 要求自定义 output.schema 同时提供 render；漏掉时运行期直接报
       * `userRender is not a function`（2026-12-02 真机实测）。
       */
      render(_args, value) {
        const parts = [];
        if (value.output.length > 0) parts.push(value.output);
        if (value.completion.length > 0) parts.push(`=> ${value.completion}`);
        if (parts.length === 0) parts.push('(no output)');
        if (value.truncated) parts.push('[console output truncated]');
        return [{
          type: 'text',
          text: `${parts.join('\n\n')}\n\n[superfast_js: ${value.duration_ms} ms]`,
        }];
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object') {
        throw new Error('superfast_js: arguments must be an object with a `code` string');
      }
      const code = args.code;
      if (typeof code !== 'string' || code.trim().length === 0) {
        throw new Error('superfast_js: `code` must be a non-empty JavaScript string');
      }
      return await service.run(code, timeoutOf(args.timeout_ms));
    },
  }));
}
