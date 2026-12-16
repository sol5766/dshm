/**
 * 技能/命令创作 Agent 工具（DSHM 自有）。
 *
 * 宿主 `hostcore/app/dshm-extensions.cjs` 提供 /dshm-ext/tool：
 *   skill_list / skill_save / command_list / command_save
 * 技能写到 $DSH_HOME/skills/<name>.md，由上游 dsh-skill-filesystem 发现；
 * 命令写到 $DSH_HOME/commands/<name>.md，由 dshm-user-commands 插件注册进上游 commands。
 * 本插件只做工具面转发与文本格式化。
 */
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { join } from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';

const name = 'dshm-extension-tools';
const inject = ['tools'];
const TOOL_PATH = '/dshm-ext/tool';

async function endpoint() {
  const home = String(process.env.DSHM_HOME ?? '').trim();
  if (home.length === 0) throw new Error('扩展服务不可用：DSHM_HOME 未设置');
  let info;
  try {
    info = JSON.parse(await readFile(join(home, 'host-ready.json'), 'utf8'));
  } catch (error) {
    throw new Error(`扩展服务不可用：读不到 host-ready.json（${error instanceof Error ? error.message : String(error)}）`);
  }
  const baseUrl = typeof info.baseUrl === 'string' ? info.baseUrl : '';
  const token = typeof info.token === 'string' ? info.token : '';
  if (baseUrl.length === 0 || token.length === 0) throw new Error('扩展服务不可用：host-ready.json 缺少 baseUrl/token');
  return { baseUrl: baseUrl.replace(/\/+$/, ''), token };
}

function postJson(baseUrl, query, body, timeoutMs = 20000) {
  return new Promise((resolvePromise, rejectPromise) => {
    let target;
    try { target = new URL(`${baseUrl}${TOOL_PATH}?${query}`); } catch (error) {
      rejectPromise(new Error(`扩展服务地址无效：${error instanceof Error ? error.message : String(error)}`)); return;
    }
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const request = http.request({
      hostname: target.hostname,
      port: target.port,
      path: target.pathname + target.search,
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': payload.length },
      timeout: timeoutMs,
    }, (response) => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = JSON.parse(text); } catch { parsed = null; }
        if (response.statusCode === undefined || response.statusCode < 200 || response.statusCode > 299) {
          const detail = parsed && typeof parsed.error === 'string' ? parsed.error : text.slice(0, 400);
          rejectPromise(new Error(`扩展服务拒绝执行（${response.statusCode}）：${detail}`)); return;
        }
        if (!parsed || typeof parsed !== 'object') { rejectPromise(new Error(`扩展服务返回的不是 JSON：${text.slice(0, 300)}`)); return; }
        resolvePromise(parsed);
      });
    });
    request.on('timeout', () => request.destroy(new Error('请求超时（扩展服务未响应）')));
    request.on('error', error => rejectPromise(new Error(`扩展服务不可用：${error.message}`)));
    request.end(payload);
  });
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

function listText(items, kind) {
  if (items.length === 0) return `当前没有用户${kind}。`;
  const lines = [`共 ${items.length} 个${kind}：`];
  for (const item of items) {
    const source = item.source === 'builtin' ? '内置' : '用户';
    const desc = item.description ? ` — ${item.description}` : '';
    const note = item.error ? `（解析异常：${item.error}）` : '';
    lines.push(`· ${item.name}（${source}）${desc}${note}`);
  }
  return lines.join('\n');
}

function apply(ctx) {
  ctx.tools.register(defineTool({
    name: 'skill_list',
    description: 'List available agent skills in DSHM (built-in ohos-* skills and user-created skills in DSH_HOME/skills). '
      + 'Use before creating a skill to avoid name conflicts.',
    parameters: {},
    output: textOutput,
    async execute() {
      const { baseUrl, token } = await endpoint();
      const result = await postJson(baseUrl, `token=${encodeURIComponent(token)}`, { action: 'skill_list' });
      if (!result.ok) throw new Error(typeof result.error === 'string' ? result.error : '技能列表读取失败');
      return { ok: true, detail: listText(Array.isArray(result.skills) ? result.skills : [], '技能') };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'skill_save',
    description: 'Create or update a user skill (SKILL.md) in DSHM. Prefer raw: pass a complete SKILL.md with YAML frontmatter '
      + '(name, description, whenToUse) followed by the instructions body; alternatively pass name/description/whenToUse/body. '
      + 'Names must match ^[a-z][a-z0-9_-]*$ and built-in ohos-* names cannot be overwritten. The skill is discovered by the upstream skill provider.',
    parameters: {
      raw: { type: 'string', description: 'Complete SKILL.md text (frontmatter + body). Recommended.' },
      name: { type: 'string', description: 'Skill name (required when not in raw frontmatter).' },
      description: { type: 'string', description: 'When this skill should be used (description field).' },
      whenToUse: { type: 'string', description: 'Optional extra trigger guidance (whenToUse field).' },
      body: { type: 'string', description: 'Skill instructions body (required when raw is omitted).' },
      originalName: { type: 'string', description: 'Set when renaming an existing user skill.' },
    },
    output: textOutput,
    async execute(args) {
      const { baseUrl, token } = await endpoint();
      const body = { action: 'skill_save' };
      for (const key of ['raw', 'name', 'description', 'whenToUse', 'body', 'originalName']) {
        if (typeof args[key] === 'string' && args[key].length > 0) body[key] = args[key];
      }
      const result = await postJson(baseUrl, `token=${encodeURIComponent(token)}`, body);
      if (!result.ok) throw new Error(typeof result.error === 'string' ? result.error : '技能保存失败');
      return { ok: true, detail: `已保存技能 ${result.name} → ${result.path}。上游技能提供方会自动发现；若列表未刷新，请新建会话或重载页面。` };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'command_list',
    description: 'List user-defined slash commands in DSHM (DSH_HOME/commands/*.md). Built-in commands like /goal and /compact are not listed here.',
    parameters: {},
    output: textOutput,
    async execute() {
      const { baseUrl, token } = await endpoint();
      const result = await postJson(baseUrl, `token=${encodeURIComponent(token)}`, { action: 'command_list' });
      if (!result.ok) throw new Error(typeof result.error === 'string' ? result.error : '命令列表读取失败');
      return { ok: true, detail: listText(Array.isArray(result.commands) ? result.commands : [], '命令') };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'command_save',
    description: 'Create or update a user slash command in DSHM. The command runs as /name and sends the body as a user prompt; '
      + 'use $ARGUMENTS in the body to substitute text typed after the command. Prefer raw: a complete markdown file with '
      + 'YAML frontmatter (name optional, description required) followed by the prompt body; or pass name/description/body. '
      + 'Built-in command names (goal, compact, feedback, record) are reserved.',
    parameters: {
      raw: { type: 'string', description: 'Complete command markdown (frontmatter description + prompt body).' },
      name: { type: 'string', description: 'Command name without slash: ^[a-z][a-z0-9_-]*$.' },
      description: { type: 'string', description: 'Short description shown in the slash command menu.' },
      body: { type: 'string', description: 'Prompt body; $ARGUMENTS is replaced by typed arguments.' },
      originalName: { type: 'string', description: 'Set when renaming an existing user command.' },
    },
    output: textOutput,
    async execute(args) {
      const { baseUrl, token } = await endpoint();
      const body = { action: 'command_save' };
      for (const key of ['raw', 'name', 'description', 'body', 'originalName']) {
        if (typeof args[key] === 'string' && args[key].length > 0) body[key] = args[key];
      }
      const result = await postJson(baseUrl, `token=${encodeURIComponent(token)}`, body);
      if (!result.ok) throw new Error(typeof result.error === 'string' ? result.error : '命令保存失败');
      return { ok: true, detail: `已保存命令 /${result.name} → ${result.path}。命令插件每约 2 秒检查目录变化并重新注册。` };
    },
  }));
}

export { apply, inject, name };
