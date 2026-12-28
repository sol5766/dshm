'use strict';
const { localOverview } = require('./dshm-hosts-overview.cjs');
const crypto = require('node:crypto');

// Only the host talks to the user's transcription provider.
async function transcribe(config, audio) {
  if (!config || typeof audio !== 'string') throw Error();
  const pcm = Buffer.from(audio, 'base64');
  if (!pcm.length || pcm.length > 640000 || pcm.length % 2) throw Error();
  const header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24); header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  const headers = { Authorization: 'Bearer ' + config.key };
  const qwen = config.url === 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
  let body;
  if (qwen) {
    headers['Content-Type'] = 'application/json';
    const data = 'data:audio/wav;base64,' + Buffer.concat([header, pcm]).toString('base64');
    headers['X-DashScope-SSE'] = 'disable';
    body = JSON.stringify({ model: config.model,
      input: { messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data } }] }] },
      parameters: { format: 'wav', sample_rate: '16000' } });
  } else {
    body = new FormData();
    if (config.url !== 'https://api.deepseek.com/v1/tools/asr') body.set('model', config.model);
    body.set('file', new Blob([header, pcm], { type: 'audio/wav' }), 'watch.wav');
  }
  const response = await fetch(config.url, { method: 'POST', body, redirect: 'error',
    signal: AbortSignal.timeout(20000), headers });
  if (!response.ok) throw Error();
  const result = await response.json();
  const text = qwen ? result.output?.sentence?.text : result.text;
  if (typeof text !== 'string' || !text.trim()) throw Error();
  return text.trim().slice(0, 4000);
}

async function dispatch(ctx, config, body) {
  if (body.action === 'voice') return { text: await transcribe(config, body.audio) };
  const sc = ctx.get('sessionController');
  const signal = AbortSignal.timeout(12000);
  if (body.action === 'list') {
    const { workspaces, ungroupedSessions } = await localOverview(ctx, 4500);
    const summarize = sessions => sessions.filter(s => !s.blank)
      .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20)
      .map(s => ({ id: s.sessionId, title: (s.title || '未命名会话').slice(0, 60),
        running: s.running, updatedAt: s.updatedAt }));
    const folders = workspaces.map(w => ({
      id: 'ws-' + w.workspaceId, name: w.title, sessions: summarize(w.sessions)
    }));
    const other = summarize(ungroupedSessions);
    if (other.length || !folders.length) folders.push({ id: 'other', name: '未分组', sessions: other });
    return { folders, voice: !!config };
  }
  const sessionId = body.id;
  if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 256) throw Error();
  if (body.action === 'models') {
    const llm = ctx.get('llm');
    const groups = await Promise.all(llm.listProviders().map(async provider => {
      let models;
      try { models = await llm.listModels(provider.id); } catch { return []; }
      return models.map(m => ({provider:provider.id, model:m.id,
        id:JSON.stringify([provider.id, m.id]), name:m.name || m.id}));
    }));
    const projection = await sc.projections({sessionId}, signal);
    const selection = projection?.values?.modelSelection;
    const active = selection?.next ?? selection?.lastUsed ?? ctx.get('agentDefaultModel')?.currentSelection?.();
    const models = groups.flat();
    if (active?.model && active.provider && !models.some(m => m.provider === active.provider && m.model === active.model)) {
      models.unshift({provider:active.provider, model:active.model, name:active.model, id:JSON.stringify([active.provider, active.model])});
    }
    // listModels strips reasoning metadata. Ask the owning adapter for exact capabilities.
    let index = 0;
    await Promise.all(Array.from({length:Math.min(6, models.length)}, async () => {
      while (index < models.length) {
        const item = models[index++];
        try {
          const info = await llm.resolveModelInfo(item.provider, item.model, signal);
          item.efforts = (info.reasoning?.efforts ?? []).map(e => ({id:e.id, name:e.name || e.id}));
          item.defaultEffort = info.reasoning?.defaultEffort || '';
        } catch { item.unavailable = true; }
      }
    }));
    const names = new Set();
    const duplicates = new Set();
    for (const m of models) { if (names.has(m.name)) duplicates.add(m.name); names.add(m.name); }
    for (const m of models) {
      if (duplicates.has(m.name)) m.name += ' · ' + m.provider;
    }
    return { models, text: active?.model || '', provider: active?.provider || '',
      reasoningEffort: active?.reasoningEffort || '' };
  }
  if (body.action === 'selectModel') {
    const { provider, model } = body;
    if (typeof provider !== 'string' || typeof model !== 'string' || !provider || !model) throw Error();
    const request = { sessionId, provider, model };
    if (typeof body.reasoningEffort === 'string' && body.reasoningEffort) request.reasoningEffort = body.reasoningEffort;
    const { selected } = await sc.selectModel(request);
    if (selected.model !== model || selected.provider !== provider ||
        (request.reasoningEffort && request.reasoningEffort !== selected.reasoningEffort)) throw Error();
    return { text: selected.model, provider: selected.provider, reasoningEffort: selected.reasoningEffort || '' };
  }
  if (body.action === 'create') {
    if (!sessionId.startsWith('ws-') && sessionId !== 'other') throw Error();
    const result = await sc.create(sessionId === 'other' ? {} : { workspaceId: sessionId.slice(3) });
    return { id: result.sessionId };
  }
  if (body.action === 'stop') {
    await sc.cancel({ sessionId });
    return { stopped: true };
  }
  if (body.action === 'send' && typeof body.text === 'string' && body.text.trim() && body.text.length <= 4000) {
    const requestId = 'watch-' + crypto.randomUUID();
    const result = await sc.prompt({ sessionId, requestId,
      mode: 'queue', content: [{ type: 'text', text: body.text.trim() }] }, signal);
    if (result?.accepted === false) throw Error();
    return { sent: true, requestId };
  }
  if (body.action !== 'page') throw Error();
  // Omit throughSeq to use the controller's observed end. -1 selects empty history.
  const page = await sc.page({ address: { kind: 'session', sessionId }, maxMessages: 30 }, signal);
  const items = [];
  // History pages may overlap or arrive newest first. Sequence is scoped to the session.
  const events = new Map();
  for (const { event } of page.records) {
    if (Number.isSafeInteger(event?.seq)) events.set(event.seq, event);
  }
  let running = false;
  for (const event of [...events.values()].sort((a,b) => a.seq - b.seq)) {
    if (event.type === 'turn/start' || event.type === 'turn/end') running = event.type === 'turn/start';
    if (!['user/message', 'assistant/message'].includes(event?.type)) continue;
    if (event.data?.source?.kind === 'user-question-reply') continue;
    const blocks = event.data?.message?.content ?? event.data?.content;
    const raw = Array.isArray(blocks) ? blocks.filter(b => b.type === 'text').map(b => b.text).join('\n') : '';
    const text = event.type === 'user/message' ? visibleUserText(raw) : raw;
    if (!text) continue;
    const rpcId = event.type === 'user/message' ? event.data?.source?.rpcId : undefined;
    const requestId = typeof rpcId === 'string' && /^watch-[a-f0-9-]{36}$/.test(rpcId) ? rpcId : undefined;
    const time = typeof event.time === 'number' ? event.time : Date.parse(event.time);
    items.push({ id: String(event.seq), time: Number.isFinite(time) ? time : 0, requestId,
      title: event.type === 'user/message' ? '我' : 'DSHM', text: text.slice(0, 4000) });
  }
  return { items: items.slice(-12), running, voice: !!config };
}

async function read(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > limit) throw Error();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

// Mirror ordinary questions into the same session. The original UI stays in the
// waterfall; the first answer wins. Never route approvals or plan reviews here.
function watchEvents(ctx) {
  const questions = new Map();
  const feeds = new Map();
  ctx.on?.('user-questions/request', async (req, next) => {
    const id = req.agent?.session?.id;
    if (!id || !req.questions?.length || req.questions.some(q => q.intent) || req.signal?.aborted) return next();
    const callId = req.wait?.callId || crypto.randomUUID();
    const abort = new AbortController();
    const original = req.signal;
    req.signal = original ? AbortSignal.any([original, abort.signal]) : abort.signal;
    let finish;
    const watch = new Promise(resolve => { finish = resolve; });
    const entry = { id, callId, questions: req.questions, finish, signal: req.signal };
    questions.set(callId, entry);
    feeds.get(id)?.notify();
    const cancelled = new Promise((_, reject) => {
      req.signal.addEventListener('abort', () => reject(req.signal.reason), {once:true});
    });
    try {
      const other = Promise.resolve().then(next).catch(error => {
        if (error.code !== 'NO_PROVIDER' || !feeds.has(id)) throw error;
        return watch;
      });
      return await Promise.race([watch, other, cancelled]);
    } finally {
      questions.delete(callId);
      abort.abort();
      feeds.get(id)?.notify();
    }
  }, {global:true, prepend:true});

  function current(id) {
    const live = [...questions.values()].find(q => q.id === id && !q.signal.aborted && !q.sent);
    if (live) return live;
    const agent = ctx.get('agents')?.get?.(id);
    if (agent) return ctx.get('userQuestions')?.continued?.(agent)?.[0];
  }

  async function answer(id, body) {
    const q = current(id);
    if (!q || q.callId !== body.callId || !Array.isArray(body.answers) || body.answers.length !== q.questions.length) throw Error();
    const answers = q.questions.map(question => {
      const item = body.answers.find(a => a.id === question.id);
      const selected = item?.selected;
      const custom = typeof item?.custom === 'string' ? item.custom.trim() : '';
      if (!Array.isArray(selected) || (!question.multiSelect && selected.length > 1) ||
          new Set(selected).size !== selected.length || (!selected.length && !custom) || custom.length > 4000 ||
          selected.some(label => !question.options?.some(opt => opt.label === label))) throw Error();
      return {id:question.id, selected, ...(custom ? {custom} : {})};
    });
    if (q.finish) {
      q.sent = true;
      q.finish({answers});
    } else {
      const agent = ctx.get('agents').get(id);
      if (!await ctx.get('userQuestions').answer(agent, q.callId, {answers})) throw Error();
    }
    return {answered:true};
  }

  function start(id) {
    const ctrl = new AbortController();
    let timer, expiry, text = '', change = 0;
    const waiters = new Set();
    const feed = {
      revision: 0, text: '', change: 0,
      refresh() { change++; feed.notify(); },
      notify() {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          feed.text = text;
          feed.change = change;
          feed.revision++;
          for (const done of [...waiters]) done();
        }, 40);
      },
      close() {
        if (feeds.get(id) !== feed) return;
        feeds.delete(id);
        ctrl.abort();
        clearTimeout(timer);
        clearTimeout(expiry);
        for (const done of [...waiters]) done();
      },
      async read(after) {
        clearTimeout(expiry);
        expiry = setTimeout(feed.close, 30000);
        expiry.unref?.();
        if (after === feed.revision) await new Promise(resolve => {
          const done = () => { clearTimeout(timeout); waiters.delete(done); resolve(); };
          const timeout = setTimeout(done, 12000);
          waiters.add(done);
        });
        if (ctrl.signal.aborted) throw Error();
        const q = current(id);
        return {push:true, id, revision:feed.revision, change:feed.change, stream:feed.text,
          callId:q?.callId || '', questions:q?.questions || []};
      }
    };
    feeds.set(id, feed);
    (async () => {
      const source = ctx.get('sessionController').follow({
        address:{kind:'session',sessionId:id}, maxMessages:2, assistantStream:true
      }, ctrl.signal);
      for await (const item of source) {
        if (ctrl.signal.aborted) break;
        if (item.type === 'snapshot') {
          text = (item.assistantStream?.activeAttempt?.stream ?? [])
            .filter(r => r.type === 'text-chunks').flatMap(r => r.texts).join('').slice(-4000);
        } else if (item.type === 'assistant-stream') {
          const frame = item.frame;
          if (frame.type === 'start') text = '';
          else if (frame.type === 'chunk' && frame.chunk.type === 'text-delta') {
            text = (text + frame.chunk.text).slice(-4000);
          } else continue;
        } else if (item.type === 'event') {
          const type = item.event.type;
          if (!['user/message', 'assistant/message', 'turn/start', 'turn/end'].includes(type)) continue;
          if (type !== 'turn/start') text = '';
          change++;
        } else continue;
        feed.notify();
      }
    })().catch(() => {}).finally(feed.close);
    return feed;
  }
  return {
    answer,
    refreshVoice() { for (const feed of feeds.values()) feed.refresh(); },
    follow(id, revision) {
      if (typeof id !== 'string' || !id || id.length > 256) throw Error();
      if (!feeds.has(id) && feeds.size >= 8) feeds.values().next().value.close();
      return (feeds.get(id) || start(id)).read(revision);
    }
  };
}

function createWatch(ctx) {
  const events = watchEvents(ctx);
  let config;
  return async body => {
    if (body.action === 'answer') return events.answer(body.id, body);
    if (body.action === 'follow') return events.follow(body.id, body.revision);
    const hadVoice = !!config;
    if (body.action === 'clear') config = null;
    else if (body.action === 'configure') {
      const url = new URL(body.url);
      if (url.protocol !== 'https:' || url.username || url.password || !body.model?.trim() || !body.key?.trim()) throw Error();
      config = { url: url.href, model: body.model.trim(), key: body.key.trim() };
    } else if (body.action !== 'state') return dispatch(ctx, config, body);
    if (hadVoice !== !!config) events.refreshVoice();
    return { voice: !!config };
  };
}
// Native ArkTS clients authenticate with the per-launch token, not WebView cookies.
function registerWatch(ctx, home) {
  const fs = require('node:fs');
  const path = require('node:path');
  const handle = createWatch(ctx);
  ctx.webServer.register({
    kind: 'exact', path: '/dshm-watch/control', auth: 'anonymous',
    handler: async (req, res) => {
      const send = (status, body) => {
        res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify(body));
      };
      try {
        if (req.method !== 'POST' || req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host) ||
          !['::ffff:127.0.0.1', '127.0.0.1', '::1'].includes(req.socket.remoteAddress) ||
          !/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(403, { ok: false });
        const expected = JSON.parse(fs.readFileSync(path.join(home, 'host-ready.json'), 'utf8')).token;
        const supplied = req.headers['x-dshm-token'];
        if (!expected || !supplied || Buffer.byteLength(supplied) !== Buffer.byteLength(expected) ||
          !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) return send(403, { ok: false });
        send(200, { ok: true, ...await handle(await read(req, 900000)) });
      } catch { send(400, { ok: false }); }
    }
  });
}
module.exports = { registerWatch };

// HMOS-Remote injected.ts: remove host context before truncating the watch history.
function visibleUserText(raw) {
  const text = raw.replace(/<(system-reminder|command-name|command-message|command-args|local-command-stdout|local-command-caveat|task-notification)(?=[>\s])[\s\S]*?(?:<\/\1>|$)/g, '').trim();
  return text.startsWith('Current runtime context. This snapshot supersedes') ||
    text.startsWith('Time sampled while preparing turn') ? '' : text;
}
