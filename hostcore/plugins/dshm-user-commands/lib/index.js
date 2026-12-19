/**
 * DSHM 用户斜杠命令提供方（宿主侧）。
 *
 * 读取 $DSH_HOME/commands/*.md（frontmatter: description，可选 name；正文为提示词），
 * 通过上游 `ctx.commands.register` 注册为全局斜杠命令：
 *   · 触发后把正文里的 $ARGUMENTS 替换为用户输入（无占位符时把输入追加到末尾）；
 *   · 用 `invocation.agent.followup(createUserMessage(...))` 提交为用户消息；
 *   · 返回 { kind: 'success' }（无附加文本，不产生多余的气泡）。
 * 命令文件由 hostcore/app/dshm-extensions.cjs 写入；本插件每 2 秒检查目录签名，变化时先注销旧命令再重注册；
 * 与上游内置命令重名（goal/compact/feedback/record 等）时 register 会抛错，捕获后跳过并记录。
 * 命令名受上游 parseCommand 限制只能是小写扁平名（不支持冒号嵌套）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createUserMessage } from '@deepseek-ai/dsh-llm';

const name = 'dshm-user-commands';
const inject = ['commands'];
const RESERVED = new Set(['goal', 'compact', 'feedback', 'record']);
const NAME_RE = /^[a-z][a-z0-9_-]{0,63}$/;

function parseFrontmatter(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!source.startsWith('---\n')) return { data: {}, body: source.trim() };
  const end = source.indexOf('\n---', 4);
  if (end < 0) return { data: {}, body: source.trim() };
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

function apply(ctx) {
  const home = String(process.env.DSHM_HOME || '').trim();
  const dir = home.length > 0 ? path.join(home, 'commands') : '';
  let disposers = [];
  let lastSignature = '';

  function signature() {
    if (dir.length === 0) return '';
    try {
      return readdirSync(dir).filter((entry) => entry.endsWith('.md')).sort().map((entry) => {
        try {
          const stat = statSync(path.join(dir, entry));
          return `${entry}:${stat.size}:${stat.mtimeMs}`;
        } catch { return `${entry}:?`; }
      }).join('|');
    } catch { return ''; }
  }

  function unregisterAll() {
    for (const dispose of disposers) {
      try { dispose(); } catch { /* 忽略注销失败 */ }
    }
    disposers = [];
  }

  function load() {
    const current = signature();
    if (current === lastSignature) return;
    lastSignature = current;
    unregisterAll();
    if (dir.length === 0) return;
    let entries = [];
    try { entries = readdirSync(dir).filter((entry) => entry.endsWith('.md')).sort(); } catch { return; }
    for (const file of entries) {
      const commandName = file.slice(0, -3);
      if (!NAME_RE.test(commandName) || RESERVED.has(commandName)) continue;
      let text = '';
      try { text = readFileSync(path.join(dir, file), 'utf8'); } catch { continue; }
      let parsed;
      try { parsed = parseFrontmatter(text); } catch { continue; }
      const description = String(parsed.data.description || '').trim();
      const promptBody = parsed.body;
      if (description.length === 0 || promptBody.length === 0) continue;
      try {
        const dispose = ctx.commands.register({
          definitionId: `@deepseek-ai/dshm-user-commands/${commandName}`,
          name: commandName,
          description,
          input: { hint: '[arguments]' },
          handler: (invocation) => {
            const rawInput = typeof invocation.rawInput === 'string' ? invocation.rawInput.trim() : '';
            const prompt = promptBody.includes('$ARGUMENTS')
              ? promptBody.split('$ARGUMENTS').join(rawInput)
              : (rawInput.length > 0 ? `${promptBody}\n\n${rawInput}` : promptBody);
            invocation.agent.followup(createUserMessage({
              content: [{ type: 'text', text: prompt }],
              source: { kind: 'user' }
            }));
            return { kind: 'success' };
          }
        });
        disposers.push(dispose);
      } catch (error) {
        console.log(`[${name}] 跳过命令 /${commandName}：${error instanceof Error ? error.message : String(error)}`);
      }
    }
    console.log(`[${name}] 已加载 ${disposers.length} 条用户命令（${dir}）`);
  }

  load();
  const timer = setInterval(load, 2000);
  if (typeof timer.unref === 'function') timer.unref();
  ctx.effect(() => () => {
    clearInterval(timer);
    unregisterAll();
  }, 'dshm-user-commands watcher');
}

export { apply, inject, name };
