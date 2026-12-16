'use strict';
/*
 * dshm-extensions.cjs —— 端侧「技能与命令」文件管理 API。
 *
 * 负责：
 *   · $DSH_HOME/skills/*.md   —— 用户技能（与 dsh-skill-filesystem 的 user-dsh root 同目录；
 *     内置 ohos-*.md 也在这里，由 dshm-skills.js 从 HSP 同步，本模块拒绝覆盖/删除内置名）。
 *   · $DSH_HOME/commands/*.md —— 用户斜杠命令（由 dshm-user-commands 插件注册进上游 commands 服务）。
 *   · 同源 UI 路由（/dshm-ext/*，auth:'required' + loopback 同源校验）；
 *   · 模型工具转发路由（/dshm-ext/tool，token 鉴权，供 dshm-extension-tools 插件调用）。
 *
 * 只做文件读写与校验，不依赖上游模块；增删文件由上游 skill watcher / DSHM 命令插件感知。
 */
const fs = require('node:fs');
const path = require('node:path');

const MAX_BODY = 256 * 1024;
const MAX_SKILL_BYTES = 200 * 1024;
const NAME_RE = /^[a-z][a-z0-9_-]{0,63}$/;
const RESERVED_COMMANDS = new Set(['goal', 'compact', 'feedback', 'record']);

function sendJson(response, status, body) {
  if (response.destroyed) return;
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  response.end(JSON.stringify(body));
}

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString('utf8');
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY) throw fail(413, 'Request body too large');
  }
  try {
    const parsed = JSON.parse(body || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not object');
    return parsed;
  } catch {
    throw fail(400, 'Invalid JSON body');
  }
}

function loopbackSameOrigin(request, requireOrigin) {
  const host = String(request.headers.host || '');
  if (!/^127\.0\.0\.1:\d+$/.test(host)
    || !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket?.remoteAddress)) return false;
  const expected = `http://${host}`;
  if (request.headers.origin && request.headers.origin !== expected) return false;
  if (requireOrigin && request.headers.origin !== expected) return false;
  if (!requireOrigin && request.headers.origin !== expected && request.headers['sec-fetch-site'] !== 'same-origin') return false;
  const site = request.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  return true;
}

function yamlScalar(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  return JSON.stringify(text);
}

/** 解析单层 YAML frontmatter（只支持单行 key: value；足够技能/命令元数据用）。 */
function parseFrontmatter(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!source.startsWith('---\n')) return { data: {}, body: source.trim() };
  const end = source.indexOf('\n---', 4);
  if (end < 0) throw fail(400, 'frontmatter 未闭合（缺少结尾 ---）');
  const head = source.slice(4, end);
  let index = end + 4;
  if (source[index] === '\n') index += 1;
  const body = source.slice(index).replace(/^\s+/, '').trimEnd();
  const data = {};
  for (const rawLine of head.split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) continue;
    const separator = line.indexOf(':');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      try { value = JSON.parse(value); } catch { value = value.slice(1, -1); }
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1).replace(/''/g, "'");
    }
    data[key] = value;
  }
  return { data, body };
}

function buildSkillContent({ name, description, whenToUse, body }) {
  const lines = ['---', `name: ${yamlScalar(name)}`, `description: ${yamlScalar(description)}`];
  if (typeof whenToUse === 'string' && whenToUse.trim().length > 0) lines.push(`whenToUse: ${yamlScalar(whenToUse)}`);
  lines.push('---', '', String(body ?? '').trim(), '');
  return lines.join('\n');
}

function buildCommandContent({ name, description, body }) {
  const lines = ['---'];
  if (typeof name === 'string' && name.length > 0) lines.push(`name: ${yamlScalar(name)}`);
  lines.push(`description: ${yamlScalar(description)}`, '---', '', String(body ?? '').trim(), '');
  return lines.join('\n');
}

function validateName(name, label) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) {
    throw fail(400, `${label} 名称必须是小写字母开头、仅含 a-z0-9_- 且不超过 64 字符`);
  }
  return name;
}

function normalizeSkillInput(body) {
  const raw = typeof body.raw === 'string' ? body.raw : '';
  if (raw.length > 0) {
    if (Buffer.byteLength(raw, 'utf8') > MAX_SKILL_BYTES) throw fail(413, '技能内容超过 200 KiB');
    const parsed = parseFrontmatter(raw);
    const data = parsed.data;
    const name = validateName(String(body.name || data.name || '').trim(), '技能');
    const description = String(data.description || body.description || '').trim();
    if (description.length === 0) throw fail(400, 'SKILL.md 需要 description（frontmatter 或字段）');
    const whenToUse = String(data.whenToUse || data.when_to_use || body.whenToUse || '').trim();
    if (parsed.body.length === 0) throw fail(400, 'SKILL.md 正文不能为空');
    return { name, description, whenToUse, body: parsed.body, content: buildSkillContent({ name, description, whenToUse, body: parsed.body }) };
  }
  const name = validateName(String(body.name || '').trim(), '技能');
  const description = String(body.description || '').trim();
  if (description.length === 0) throw fail(400, 'description 不能为空');
  const whenToUse = String(body.whenToUse || '').trim();
  const skillBody = String(body.body ?? '').trim();
  if (skillBody.length === 0) throw fail(400, '技能正文不能为空');
  const content = buildSkillContent({ name, description, whenToUse, body: skillBody });
  if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_BYTES) throw fail(413, '技能内容超过 200 KiB');
  return { name, description, whenToUse, body: skillBody, content };
}

function normalizeCommandInput(body) {
  const raw = typeof body.raw === 'string' ? body.raw : '';
  if (raw.length > 0) {
    if (Buffer.byteLength(raw, 'utf8') > MAX_SKILL_BYTES) throw fail(413, '命令内容超过 200 KiB');
    const parsed = parseFrontmatter(raw);
    const data = parsed.data;
    const name = validateName(String(body.name || data.name || '').trim(), '命令');
    const description = String(data.description || body.description || '').trim();
    if (description.length === 0) throw fail(400, '命令需要 description（frontmatter 或字段）');
    if (parsed.body.length === 0) throw fail(400, '命令提示词不能为空');
    return { name, description, body: parsed.body, content: buildCommandContent({ name, description, body: parsed.body }) };
  }
  const name = validateName(String(body.name || '').trim(), '命令');
  const description = String(body.description || '').trim();
  if (description.length === 0) throw fail(400, 'description 不能为空');
  const prompt = String(body.body ?? '').trim();
  if (prompt.length === 0) throw fail(400, '命令提示词不能为空');
  const content = buildCommandContent({ name, description, body: prompt });
  if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_BYTES) throw fail(413, '命令内容超过 200 KiB');
  return { name, description, body: prompt, content };
}

function atomicWrite(file, text) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(temp, text, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch { /* ignore */ }
    throw error;
  }
}

function register(ctx, options = {}) {
  if (!ctx?.webServer || typeof ctx.webServer.register !== 'function') throw new Error('extensions webServer unavailable');
  const home = path.resolve(String(options.home || process.env.DSHM_HOME || ''));
  if (!home || home === path.parse(home).root) throw new Error('extensions DSHM_HOME unavailable');
  const skillsDir = path.join(home, 'skills');
  const commandsDir = path.join(home, 'commands');
  const resRoot = options.resRoot ? path.resolve(String(options.resRoot)) : '';
  const builtinSkills = new Set();
  if (resRoot) {
    try {
      for (const entry of fs.readdirSync(path.join(resRoot, 'ohos-skills'))) {
        if (entry.endsWith('.md')) builtinSkills.add(entry.slice(0, -3));
      }
    } catch { /* 没有内置目录时按空集处理 */ }
  }
  for (const name of (Array.isArray(options.builtinSkillNames) ? options.builtinSkillNames : [])) {
    builtinSkills.add(String(name).replace(/\.md$/, ''));
  }

  function listMarkdown(dir, parse) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((name) => name.endsWith('.md')).sort(); } catch { names = []; }
    const items = [];
    for (const file of names) {
      const full = path.join(dir, file);
      const name = file.slice(0, -3);
      let text = '';
      try { text = fs.readFileSync(full, 'utf8'); } catch { continue; }
      let meta = {};
      let body = '';
      let error = '';
      try {
        const parsed = parseFrontmatter(text);
        meta = parsed.data;
        body = parsed.body;
      } catch (e) { error = String(e.message || e); }
      let stat = null;
      try { stat = fs.statSync(full); } catch { /* ignore */ }
      items.push({
        name,
        file,
        source: parse === 'skill' ? (builtinSkills.has(name) ? 'builtin' : 'user') : 'user',
        description: String(meta.description || ''),
        whenToUse: parse === 'skill' ? String(meta.whenToUse || meta.when_to_use || '') : '',
        updatedAt: stat ? stat.mtimeMs : 0,
        size: stat ? stat.size : Buffer.byteLength(text, 'utf8'),
        content: text,
        body,
        error
      });
    }
    return items;
  }

  const listSkills = () => listMarkdown(skillsDir, 'skill');
  const listCommands = () => listMarkdown(commandsDir, 'command');

  function saveSkill(body) {
    const normalized = normalizeSkillInput(body);
    if (builtinSkills.has(normalized.name)) throw fail(409, `内置技能 ${normalized.name} 只读，请换一个名字`);
    const originalName = typeof body.originalName === 'string' ? body.originalName.trim() : '';
    if (originalName.length > 0 && originalName !== normalized.name) {
      validateName(originalName, '原技能');
      if (builtinSkills.has(originalName)) throw fail(409, '内置技能不可重命名');
    }
    const target = path.join(skillsDir, `${normalized.name}.md`);
    atomicWrite(target, normalized.content);
    if (originalName.length > 0 && originalName !== normalized.name) {
      const old = path.join(skillsDir, `${originalName}.md`);
      if (!builtinSkills.has(originalName)) {
        try { fs.unlinkSync(old); } catch { /* 原文件不存在则忽略 */ }
      }
    }
    return { name: normalized.name, path: target, content: normalized.content };
  }

  function deleteSkill(nameValue) {
    const name = validateName(String(nameValue || '').trim(), '技能');
    if (builtinSkills.has(name)) throw fail(409, `内置技能 ${name} 不可删除`);
    const target = path.join(skillsDir, `${name}.md`);
    if (!fs.existsSync(target)) throw fail(404, `技能 ${name} 不存在`);
    fs.unlinkSync(target);
    return { name, path: target };
  }

  function saveCommand(body) {
    const normalized = normalizeCommandInput(body);
    if (RESERVED_COMMANDS.has(normalized.name)) throw fail(409, `/ ${normalized.name} 是内置命令名，请换一个名字`);
    const originalName = typeof body.originalName === 'string' ? body.originalName.trim() : '';
    if (originalName.length > 0 && originalName !== normalized.name) {
      validateName(originalName, '原命令');
      if (RESERVED_COMMANDS.has(originalName)) throw fail(409, '内置命令不可重命名');
    }
    const target = path.join(commandsDir, `${normalized.name}.md`);
    atomicWrite(target, normalized.content);
    if (originalName.length > 0 && originalName !== normalized.name) {
      const old = path.join(commandsDir, `${originalName}.md`);
      try { fs.unlinkSync(old); } catch { /* ignore */ }
    }
    return { name: normalized.name, path: target, content: normalized.content };
  }

  function deleteCommand(nameValue) {
    const name = validateName(String(nameValue || '').trim(), '命令');
    if (RESERVED_COMMANDS.has(name)) throw fail(409, `内置命令 /${name} 不可删除`);
    const target = path.join(commandsDir, `${name}.md`);
    if (!fs.existsSync(target)) throw fail(404, `命令 ${name} 不存在`);
    fs.unlinkSync(target);
    return { name, path: target };
  }

  function listPayload() {
    return { ok: true, home, skillsDir, commandsDir, skills: listSkills(), commands: listCommands() };
  }

  function errorReply(response, error) {
    sendJson(response, Number.isInteger(error.status) ? error.status : 500, {
      ok: false,
      error: String(error && error.message ? error.message : error).slice(0, 500)
    });
  }

  async function handleJson(request, response, requireOrigin, action) {
    const host = String(request.headers.host || '');
    let url;
    try { url = new URL(request.url || '/', `http://${host || '127.0.0.1'}`); } catch { sendJson(response, 400, { ok: false, error: 'Invalid request URL' }); return; }
    if (!loopbackSameOrigin(request, requireOrigin)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
    if (request.method === 'GET') {
      if (action !== 'list') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
      sendJson(response, 200, listPayload());
      return;
    }
    if (request.method !== 'POST') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
    if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
      sendJson(response, 415, { ok: false, error: 'content-type' }); return;
    }
    try {
      const body = await readBody(request);
      let result;
      if (action === 'save-skill') result = saveSkill(body);
      else if (action === 'delete-skill') result = deleteSkill(body.name);
      else if (action === 'save-command') result = saveCommand(body);
      else if (action === 'delete-command') result = deleteCommand(body.name);
      else if (action === 'list') { sendJson(response, 200, listPayload()); return; }
      else { throw fail(400, 'Unknown extensions action'); }
      sendJson(response, 200, { ok: true, ...result });
    } catch (error) {
      errorReply(response, error);
    }
  }

  const uiRoutes = [
    ['/dshm-ext/list', 'list'],
    ['/dshm-ext/save-skill', 'save-skill'],
    ['/dshm-ext/delete-skill', 'delete-skill'],
    ['/dshm-ext/save-command', 'save-command'],
    ['/dshm-ext/delete-command', 'delete-command']
  ];
  for (const [routePath, action] of uiRoutes) {
    ctx.webServer.register({
      kind: 'exact', path: routePath, auth: 'required',
      handler: async (request, response) => {
        await handleJson(request, response, action !== 'list', action);
      }
    });
  }

  ctx.webServer.register({
    kind: 'exact', path: '/dshm-ext/tool', auth: 'anonymous',
    handler: async (request, response) => {
      const host = String(request.headers.host || '');
      let url;
      try { url = new URL(request.url || '/dshm-ext/tool', `http://${host || '127.0.0.1'}`); } catch { sendJson(response, 400, { ok: false, error: 'Invalid request URL' }); return; }
      if (!['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket?.remoteAddress)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      if (typeof options.tokenOk !== 'function' || !options.tokenOk(url)) { sendJson(response, 401, { ok: false, error: 'token required' }); return; }
      if (request.method !== 'POST') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
      try {
        const body = await readBody(request);
        const action = body.action;
        let result;
        if (action === 'skill_list') result = { skills: listSkills() };
        else if (action === 'skill_save') result = saveSkill(body);
        else if (action === 'skill_delete') result = deleteSkill(body.name);
        else if (action === 'command_list') result = { commands: listCommands() };
        else if (action === 'command_save') result = saveCommand(body);
        else if (action === 'command_delete') result = deleteCommand(body.name);
        else throw fail(400, 'Unknown extensions tool action');
        sendJson(response, 200, { ok: true, ...result });
      } catch (error) {
        errorReply(response, error);
      }
    }
  });
  return () => {};
}

module.exports = { register, parseFrontmatter, buildSkillContent, buildCommandContent };
