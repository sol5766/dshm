/**
 * 文档查看 Agent 工具（DSHM 自有）。
 *
 * 宿主 `hostcore/app/dshm-office-content.cjs` 负责：
 *   · `/dshm-office/content`（Web UI 的读取/编辑）
 *   · `/dshm-office/view`（Web UI 轮询查看器定位事件）
 *   · `/dshm-office/tool`（本插件转发：outline / read / search / reveal）
 *
 * 本插件只做工具面薄转发：读取 host-ready.json 的 baseUrl/token，POST JSON。
 * 工具名用 `doc_*` 前缀，避免与上游 `dsh-tool-document` 的 `document_render/convert/recalculate` 冲突。
 * 只支持已授权工作区内的 .docx/.xlsx/.pptx；PDF 仍走上游预览。
 */
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { join } from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';

const name = 'dshm-document-tools';
const inject = ['tools'];
const TOOL_PATH = '/dshm-office/tool';
const MAX_DETAIL = 18000;

async function endpoint() {
  const home = String(process.env.DSHM_HOME ?? '').trim();
  if (home.length === 0) throw new Error('文档服务不可用：DSHM_HOME 未设置');
  let info;
  try {
    info = JSON.parse(await readFile(join(home, 'host-ready.json'), 'utf8'));
  } catch (error) {
    throw new Error(`文档服务不可用：读不到 host-ready.json（${error instanceof Error ? error.message : String(error)}）`);
  }
  const baseUrl = typeof info.baseUrl === 'string' ? info.baseUrl : '';
  const token = typeof info.token === 'string' ? info.token : '';
  if (baseUrl.length === 0 || token.length === 0) throw new Error('文档服务不可用：host-ready.json 缺少 baseUrl/token');
  return { baseUrl: baseUrl.replace(/\/+$/, ''), token };
}

function postJson(baseUrl, query, body, timeoutMs = 150000) {
  return new Promise((resolvePromise, rejectPromise) => {
    let target;
    try {
      target = new URL(`${baseUrl}${TOOL_PATH}?${query}`);
    } catch (error) {
      rejectPromise(new Error(`文档服务地址无效：${error instanceof Error ? error.message : String(error)}`));
      return;
    }
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const request = http.request({
      hostname: target.hostname,
      port: target.port,
      path: target.pathname + target.search,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': payload.length,
      },
      timeout: timeoutMs,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed;
        try { parsed = JSON.parse(text); } catch { parsed = null; }
        if (response.statusCode !== undefined && (response.statusCode < 200 || response.statusCode > 299)) {
          const detail = parsed && typeof parsed.error === 'string' ? parsed.error : text.slice(0, 400);
          rejectPromise(new Error(`文档服务拒绝执行（${response.statusCode}）：${detail}`));
          return;
        }
        if (!parsed || typeof parsed !== 'object') {
          rejectPromise(new Error(`文档服务返回的不是 JSON：${text.slice(0, 300)}`));
          return;
        }
        resolvePromise(parsed);
      });
    });
    request.on('timeout', () => request.destroy(new Error('请求超时（文档处理未在限定时间内返回）')));
    request.on('error', (error) => rejectPromise(new Error(`文档服务不可用：${error.message}`)));
    request.end(payload);
  });
}

function clampText(text, limit = MAX_DETAIL) {
  const value = String(text ?? '');
  return value.length > limit ? `${value.slice(0, limit)}\n…（已截断，共 ${value.length} 字符）` : value;
}

function quoteValue(value, max = 1600) {
  const text = String(value ?? '').replace(/\r\n/g, '\n');
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function formatRead(result, kindLabel) {
  const lines = [];
  lines.push(`${result.summary || '文档'} · 第 ${Number(result.page) + 1}/${Number(result.pages) || 1} 页 · 共 ${Number(result.total) || 0} 条`);
  if (result.anchor) lines.push(`锚点筛选：${result.anchor}${result.focus ? `（定位：${result.focus}）` : ''}`);
  const items = Array.isArray(result.items) ? result.items : [];
  if (items.length === 0) lines.push('没有匹配的内容。');
  for (const item of items) {
    const mark = result.focus === item.id ? '* ' : '';
    lines.push(`${mark}[${item.id}] ${item.label}${item.readOnly ? '（只读）' : ''}`);
    lines.push(quoteValue(item.value));
    lines.push('');
  }
  if (result.pages > 1) lines.push('下一页用 page 参数；也可以传 anchor 直接定位到某个锚点。');
  lines.push(kindLabel);
  return clampText(lines.join('\n'));
}

function formatOutline(result) {
  const lines = [];
  lines.push(`文档结构：${result.summary || ''}（共 ${Number(result.totalSections) || (result.sections || []).length} 个大纲项）`);
  const sections = Array.isArray(result.sections) ? result.sections : [];
  if (sections.length === 0) {
    lines.push('没有可提取的大纲项；可用 doc_search 按正文搜索，或直接 doc_read 分页浏览。');
  }
  for (const section of sections) {
    const text = typeof section.text === 'string' && section.text.length > 0 ? ` — ${section.text.replace(/\s+/g, ' ').slice(0, 220)}` : '';
    lines.push(`[${section.anchor}] ${section.kind} · ${section.label}${text}`);
  }
  lines.push('锚点（方括号内）可直接传给 doc_read 的 anchor 或 doc_reveal 的 anchor。');
  return clampText(lines.join('\n'));
}

function hostArgs(args) {
  const path = typeof args.path === 'string' ? args.path.trim() : '';
  if (path.length === 0) throw new Error('path 不能为空（请传已授权工作区内的绝对路径）');
  const out = { path };
  if (typeof args.anchor === 'string' && args.anchor.trim().length > 0) out.anchor = args.anchor.trim();
  if (typeof args.query === 'string') out.query = args.query;
  if (args.page !== undefined) out.page = args.page;
  if (typeof args.quote === 'string') out.quote = args.quote;
  if (typeof args.note === 'string') out.note = args.note;
  return out;
}

const textOutput = {
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ok: { type: 'boolean', required: true },
      detail: { type: 'string', required: true },
    },
  },
  render: (_args, value) => [{ type: 'text', text: value.detail }],
};

function apply(ctx) {
  ctx.tools.register(defineTool({
    name: 'doc_outline',
    description: 'Read the outline of a DOCX/XLSX/PPTX document in the authorized workspace: headings, tables, slides or sheets, '
      + 'each with a stable anchor id. Use the anchors with doc_read or doc_reveal. For layout rendering/conversion use upstream document_render/document_convert.',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path of a .docx/.xlsx/.pptx inside the authorized workspace.' },
    },
    output: textOutput,
    async execute(args) {
      const target = hostArgs(args);
      const { baseUrl, token } = await endpoint();
      const result = await postJson(baseUrl, `token=${encodeURIComponent(token)}`, { action: 'outline', ...target });
      if (!result.ok) throw new Error(typeof result.error === 'string' ? result.error : '文档大纲读取失败');
      return { ok: true, detail: formatOutline(result) };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'doc_read',
    description: 'Read a paged slice of a DOCX/XLSX/PPTX document in the authorized workspace. Pass query to filter lines, '
      + 'or anchor (from doc_outline/doc_search) to jump to a location; results use stable ids like docx:p:3 or xlsx:Sheet1:B2. '
      + 'Page size is 20 items.',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path of a .docx/.xlsx/.pptx inside the authorized workspace.' },
      page: { type: 'integer', description: 'Zero-based page number (default 0).' },
      query: { type: 'string', description: 'Optional case-insensitive text filter over labels and values.' },
      anchor: { type: 'string', description: 'Optional anchor id; returns the page containing it and marks focus.' },
    },
    output: textOutput,
    async execute(args) {
      const target = hostArgs(args);
      const { baseUrl, token } = await endpoint();
      const result = await postJson(baseUrl, `token=${encodeURIComponent(token)}`, { action: 'read', ...target });
      if (!result.ok) throw new Error(typeof result.error === 'string' ? result.error : '文档读取失败');
      return { ok: true, detail: formatRead(result, '需要改内容时请用 python 工具按 ohos-office 技能另存副本；这里只读。') };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'doc_search',
    description: 'Search a DOCX/XLSX/PPTX document in the authorized workspace by text and return matching anchors with snippets.',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path of a .docx/.xlsx/.pptx inside the authorized workspace.' },
      query: { type: 'string', required: true, description: 'Text to search (case-insensitive).' },
      page: { type: 'integer', description: 'Zero-based page number of matches (default 0).' },
    },
    output: textOutput,
    async execute(args) {
      const target = hostArgs(args);
      if (typeof target.query !== 'string' || target.query.trim().length === 0) throw new Error('query 不能为空');
      const { baseUrl, token } = await endpoint();
      const result = await postJson(baseUrl, `token=${encodeURIComponent(token)}`, { action: 'search', ...target });
      if (!result.ok) throw new Error(typeof result.error === 'string' ? result.error : '文档搜索失败');
      return { ok: true, detail: formatRead(result, '命中位置可直接用作 doc_read / doc_reveal 的 anchor。') };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'doc_reveal',
    description: 'Open/reveal a DOCX/XLSX/PPTX document in the user\'s DSHM document viewer and highlight an anchor. '
      + 'Use this when the answer refers to a specific passage/table cell/sheet cell/slide so the user can see exactly where it is. '
      + 'The viewer polls about once per second; this returns once the request is queued.',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path of a .docx/.xlsx/.pptx inside the authorized workspace.' },
      anchor: { type: 'string', description: 'Anchor id to highlight (omit to open the document at its start).' },
      quote: { type: 'string', description: 'Optional exact snippet to show as the quoted excerpt.' },
      note: { type: 'string', description: 'Optional one-sentence note to display beside the highlighted passage.' },
    },
    output: textOutput,
    async execute(args) {
      const target = hostArgs(args);
      const { baseUrl, token } = await endpoint();
      const result = await postJson(baseUrl, `token=${encodeURIComponent(token)}`, { action: 'reveal', ...target });
      if (!result.ok) throw new Error(typeof result.error === 'string' ? result.error : '文档定位请求失败');
      const where = target.anchor ? `（锚点 ${target.anchor}）` : '';
      return { ok: true, detail: `已请求文档查看器打开 ${result.path}${where}。如果客户端当前不在前台，回到应用后会显示。` };
    },
  }));
}

export { apply, inject, name };
