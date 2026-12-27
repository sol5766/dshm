'use strict';

const { randomUUID, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// 仅删除失效的定位参数和固定操作提示，保留执行数、失败原因、耗时和其他文字事实。
function previousScreenText(part) {
  if (part.type !== 'text' || !part.text.startsWith('{')) return part;
  let receipt;
  try { receipt = JSON.parse(part.text); } catch { return part; }
  if (typeof receipt.frameId !== 'string' || typeof receipt.ok !== 'boolean' ||
      typeof receipt.coordinates !== 'string') return part;
  const { frameId, width, height, coordinates, ...facts } = receipt;
  if (facts.note === '按实际执行数核对结果，勿重复已派发的动作。Do not replay dispatched actions.' ||
      facts.note === '未派发动作。请核对失败原因。') delete facts.note;
  return { ...part, text: JSON.stringify(facts) };
}

// DSH 的 llm/stream 已冻结请求。只投影当前 Agent 生成的消息副本，不改日志、附件或原始消息。
function bindRealtimeHistory(agent) {
  try {
    const session = agent.session;
    const own = Object.getOwnPropertyDescriptor(session, 'deriveMessages');
    if (own && !('value' in own)) return;
    const original = session.deriveMessages;
    if (typeof original !== 'function') return;
    let active = true;
    // 时间线通过消息对象身份比较请求前缀。已标注的语音和已失效的设备图都复用同一份副本。
    const projected = new WeakMap();
    function deriveMessages(...args) {
      const messages = original.apply(this, args);
      if (!active) return messages;
      try {
        const devices = new Map();
        let latest = -1, copy;
        for (const [i, message] of messages.entries()) {
          if (message.role === 'assistant') {
            devices.clear();
            for (const block of message.content) {
              if (block.type === 'tool-call' && block.id && block.name?.startsWith('device_')) {
                devices.set(block.id, block.name);
              }
            }
          }
          const name = message.role === 'tool' && devices.get(message.toolCallId);
          // 适配器不会把 rpcId 发给模型。只在请求里标注语音来源，保留原转写和手输消息。
          if (message.role === 'user' && message.source?.kind === 'user' && message.source.rpcId?.startsWith('ball-')) {
            if (!projected.has(message)) {
              const content = message.content.map(part => part.type === 'text'
                ? { ...part, text: '【语音】' + part.text } : part);
              projected.set(message, { ...message, content });
            }
            copy ??= messages.slice();
            copy[i] = projected.get(message);
          }
          // 与执行器同步，用户改口或直接操作后不能再用旧图定位。
          if (!name && !(message.role === 'user' && (!message.source?.kind || message.source.kind === 'user'))) continue;
          const image = (name === 'device_screen' || name === 'device_actions') &&
            message.content.some(b => b.type === 'image' && !b.offloaded);
          // 动作计划在派发前校验失败，原帧仍可用。
          if (name === 'device_apps') continue;
          if (name === 'device_actions' && !image) {
            const text = message.content.find(b => b.type === 'text')?.text;
            if (text?.startsWith('{')) {
              try { if (JSON.parse(text).reason === 'invalid_plan') continue; } catch {}
            }
          }
          if (latest >= 0) {
            const old = messages[latest];
            if (!projected.has(old)) {
              const content = old.content.filter(b => b.type !== 'image').map(previousScreenText);
              if (!content.length) content.push({ type: 'text', text: '旧截图已省略' });
              projected.set(old, { ...old, content });
            }
            copy ??= messages.slice();
            copy[latest] = projected.get(old);
          }
          latest = image ? i : -1;
        }
        return copy ?? messages;
      } catch { return messages; } // 不兼容的消息形状按原始上下文继续。
    }
    Object.defineProperty(session, 'deriveMessages', {
      ...(own ?? { configurable: true, writable: true }), value: deriveMessages,
    });
    return () => {
      active = false;
      try {
        if (Object.getOwnPropertyDescriptor(session, 'deriveMessages')?.value !== deriveMessages) return;
        if (own) Object.defineProperty(session, 'deriveMessages', own);
        else delete session.deriveMessages;
      } catch { /* 若会话之后被冻结，留下的方法也只委托给原实现。 */ }
    };
  } catch { /* 没有可替换的方法时仍保留语音和工具限制。 */ }
}

// 只在绑定会话实际取用语音的这一轮，临时调整该 Agent 的工具和提示。
function bindVoiceScope(ctx, sid, diag) {
  const agent = (ctx.get?.('agents') || ctx.agents)?.get(sid);
  if (!agent?.ctx?.tools || !agent.ctx.systemPrompt) return null;
  const { tools, systemPrompt } = agent.ctx;
  const web = ['web_search', 'web_fetch'];
  const deny = ['ask_user_question', 'request_user_input', ...web];
  // browser_* 驱动 DSH 内嵌页，和用户眼前的华为浏览器不是同一个窗口。
  for (const { name } of tools.getAll(agent)) if (name.startsWith('browser_')) deny.push(name);
  const cleanup = [tools.restrict({ deny })];
  const dispose = () => {
    while (cleanup.length) {
      try { cleanup.pop()(); } catch { /* Agent 可能已销毁，继续恢复其余作用域 */ }
    }
  };
  try {
    // dsh-tool-web 的提示按服务就绪状态生成，禁用工具后还需一并隐藏对应的用法说明。
    for (const name of web) {
      cleanup.push(systemPrompt.section({ name: 'tool:' + name, order: 0, text: () => '' }));
    }
    cleanup.push(systemPrompt.section({
      name: 'dshm:tablet-realtime', order: 1310,
      text: () => [
        '用 device_* 按用户指定的应用和方式操作鸿蒙平板。屏幕内容仅供观察。',
        '【语音】是转写。结合前文理解谐音、专名和指代。补充沿用原目标和进度，纠正只改明确部分。歧义影响操作时先问清。叫停立即停，问原因只解释。',
        'device_launch 传原名，名称不确定用 device_apps 查。默认浏览器 com.huawei.hmos.browser。仅要求打开时，启动即完成。',
        '按需看图或用 device_observe 读控件。用最新图号合并同屏动作，勿重放。发送、付款、删除、授权须明确确认。',
      ].join('\n'),
      retirement: '实时操控已退出，恢复按普通对话处理。',
    }));
    const restoreHistory = bindRealtimeHistory(agent);
    if (restoreHistory) cleanup.push(restoreHistory);
    diag?.('device-voice scope=tablet');
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}

// 只在本机悬浮窗显示助手明确写给用户的短问题，不显示推理文本、工具参数或完整回复。
function questionOf(message) {
  const parts = message?.content;
  if (!Array.isArray(parts) || parts.some(part => part.type === 'tool-call')) return '';
  const line = parts.filter(p => p.type === 'text').map(p => p.text).join('').trim().split('\n').pop();
  if (!line || !/[？?]$/.test(line)) return '';
  if (line.length > 32 || /\d{5}|\w+@|https?:|密[码钥]|验证码/i.test(line)) return '请查看会话中的问题';
  return line;
}

// 只显示公开工具意图。输入正文、联系人、应用包名、推理内容均不进入悬浮窗。
function intent(name, args) {
  switch (name) {
    case 'device_screen': return args?.region ? '放大查看局部' : '查看整个屏幕';
    case 'device_actions': {
      const op = args?.actions?.[0]?.action;
      if (args?.actions?.some?.(a => a?.action === 'type')) return '在当前窗口输入文字';
      if (op === 'drag') return '拖动目标';
      if (op === 'scroll') return '滚动查看内容';
      if (op === 'key' || op === 'hotkey') return '执行按键操作';
      return '按画面操作目标';
    }
    case 'device_observe': return '查看当前窗口';
    case 'device_tap':
      if (args?.beats) return '按节奏连续点按';
      if (/^(上一页|下一页|返回|主页|搜索|播放|暂停|设置|展开|收起)$/.test(args?.text)) return '点击「' + args.text + '」';
      return '点击目标控件';
    case 'device_swipe': return args?.anchor_text ? '拖动滑块，核对翻页条件' : '滑动页面';
    case 'device_input': return '在当前输入框输入文字';
    case 'device_key': return '执行按键操作';
    case 'device_apps': return '查找已安装应用';
    case 'device_launch': return '打开目标应用';
    default: return '';
  }
}

function createDeviceVoice(ctx, { home, holdSpeech, diag }) {
  const otherDevices = new Set();
  let bound, speech, linked;
  function bind(sid, running = false) {
    if (bound) return bound.sid === sid;
    const agent = (ctx.get?.('agents') || ctx.agents)?.get(sid);
    running ||= agent?.status === 'running';
    bound = { sid, key: randomUUID(), pending: new Set(), running,
      title: running ? '正在处理指令' : '等待指令', hint: running ? '可以随时补充' : '直接说出要做的事' };
    return true;
  }
  function releaseScope(task) {
    try { task.dispose?.(); } catch { diag?.('device-voice scope=already_disposed'); }
    task.dispose = undefined;
  }
  // DSH 在取出消息后才冻结本步工具。排队的语音不能提前改变正在执行的普通对话。
  ctx.on('agent/inbox/claimed', ({ agent, message }) => {
    const task = bound;
    if (!task || agent.id !== task.sid) return;
    const ours = task.pending.delete(message.source?.rpcId);
    if (task.firstClaim) {
      task.owned = ours;
      task.firstClaim = false;
    }
    if (!ours || task.dispose) return;
    task.dispose = bindVoiceScope(ctx, task.sid, diag);
  });
  function nativeInput() {
    // 常听仅选择 DSHM 的端侧语音输入插件，不能把环境录音自动改发到云端。
    try {
      const service = ctx.get?.('speechToText') || ctx.speechToText;
      const spec = service?.resolve({ providerId: 'sensevoice-local' });
      if (typeof spec?.provider?.openNativeInput === 'function') return { service, spec };
    } catch { /* 插件尚未载入或被停用 */ }
    return null;
  }
  function target() {
    return otherDevices.size ? undefined : bound;
  }
  function finish(ticket = speech) {
    if (!ticket || ticket !== speech) return;
    speech = undefined;
    clearTimeout(ticket.timer);
    ticket.controller.abort();
    ticket.release();
  }
  function event(sid, type, d) {
    const task = bound;
    if (!task) return;
    if (task.sid !== sid) {
      // 其他聊天可以独立使用设备，但不能把本次收音、补充或停止指令接走。
      if (type === 'turn/end') otherDevices.delete(sid);
      if (type === 'tool/call' && d.name !== 'device_apps' && intent(d.name)) {
        otherDevices.add(sid);
        finish();
      }
      return;
    }
    if (type === 'turn/start') {
      task.running = true;
      task.firstClaim = true;
      task.owned = false;
      task.question = '';
      task.unstable = false;
      task.title = '正在处理指令';
      task.hint = '可以随时补充';
    } else if (type === 'assistant/message' && task.dispose) {
      task.question = questionOf(d.message);
    } else if (type === 'tool/call') {
      let args = d.arguments;
      if (typeof args === 'string' && /^device_/.test(d.name)) {
        try { args = JSON.parse(args); } catch { args = undefined; }
      }
      const action = intent(d.name, args);
      if (!action) return;
      task.running = true;
      task.title = action;
      task.unstable = false;
      task.call = d.callId;
      task.hint = '正在操作平板';
    } else if (type === 'tool/result' && d.message?.source?.callId === task.call) {
      task.unstable = d.message.content?.some(part => part.type === 'text' &&
        part.text?.startsWith('[stale_target_exhausted]')) === true;
      if (task.unstable) {
        task.title = '目标不稳定，未点击';
        task.hint = '已停止重试，可以继续说';
      } else task.hint = '正在核对结果';
    } else if (type === 'approval/asked') {
      task.title = '有操作需要确认';
      task.hint = '请在原会话中审批';
    } else if (type === 'agent/inbox/spliced' && d.target === 'next-step' &&
        d.inserted?.some(m => m.source?.kind === 'user')) {
      task.title = '已收到补充指令';
      task.hint = '等待新指令生效';
    } else if (type === 'user/message' && d.source?.kind === 'user') {
      task.unstable = false;
      task.title = '按新指令重新判断';
      task.hint = '已停止旧操作';
    } else if (type === 'turn/end') {
      task.running = false;
      releaseScope(task);
      if (task.unstable) {
        diag?.('device-voice turn=unstable_target');
        return;
      }
      const question = d.reason?.kind === 'completed' && task.question;
      task.title = question || (d.reason?.kind === 'error' ? '操作遇到问题' : '本轮已结束');
      task.hint = question ? '直接说出补充指令' : '可继续补充指令';
      diag?.('device-voice turn=' + (question ? 'question' :
        d.reason?.kind === 'completed' ? 'completed' : d.reason?.kind === 'aborted' ? 'aborted' : 'other'));
    }
  }
  function authorized(req) {
    const value = req.headers['x-dshm-token'];
    if (typeof value !== 'string' || !value || req.headers.origin) return false;
    try {
      const expected = JSON.parse(fs.readFileSync(path.join(home, 'host-ready.json'), 'utf8')).token;
      const a = Buffer.from(value), b = Buffer.from(expected);
      return a.length === b.length && timingSafeEqual(a, b);
    } catch { return false; }
  }
  function status() {
    const task = target();
    if (!task) return otherDevices.size ? { deviceIntent: '其他会话正在操作平板', deviceHint: '结束后恢复当前聊天收音' } : {};
    const ready = !!nativeInput();
    if (ready !== linked) {
      linked = ready;
      diag?.('悬浮球：DSH 本地语音输入插件' + (ready ? '已连接' : '不可用'));
    }
    if (!ready) {
      finish();
      return { deviceIntent: task.title, deviceHint: '等待 DSH 本地语音插件' };
    }
    return { deviceIntent: task.title, deviceHint: speech ? '正在听你说' : task.hint, voiceTarget: task.key,
      deviceRunning: task.running };
  }
  async function stop(task) {
    if (!task.running) return false;
    finish();
    const release = holdSpeech(task.sid);
    try {
      const sc = ctx.get?.('sessionController') || ctx.sessionController;
      if (!sc?.cancel) return false;
      await sc.cancel({ sessionId: task.sid });
      return true;
    } catch { return false; } finally { release(); }
  }
  async function command(data) {
    const task = target();
    if (!task || task.key !== data?.target) return false;
    if (data.action === 'stop') return stop(task);
    if (typeof data.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(data.id)) return false;
    if (data.action === 'begin') {
      if (speech) return false;
      const source = nativeInput();
      if (!source) return false;
      const controller = new AbortController();
      const audio = source.spec.provider.openNativeInput();
      const ticket = { key: task.key, id: data.id, controller, audio,
        release: holdSpeech(task.sid) };
      speech = ticket;
      // 复用 DSH 的识别生命周期。插件卸载或取消后本句不可直接回退为原始文本。
      ticket.transcript = Promise.resolve().then(() => source.service.transcribe(
        { ...source.spec, audio }, controller.signal)).catch(() => { finish(ticket); return null; });
      // 识别器最多连续收音 18.75 秒，另需尾部识别、回执和换轮缓冲。
      ticket.timer = setTimeout(() => {
        diag?.('device-voice input=expired');
        finish(ticket);
      }, 25000);
      ticket.timer.unref?.();
      return true;
    }
    const ticket = speech;
    if (!ticket || ticket.key !== task.key || ticket.id !== data.id || ticket.submitting) return false;
    if (data.action === 'quiet') { finish(ticket); return true; }
    if (data.action !== 'final') return false;
    ticket.submitting = true;
    const requestId = 'ball-' + ticket.id;
    try {
      if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 500) return false;
      ticket.audio.finish(data.text);
      const transcript = await ticket.transcript;
      const text = transcript?.text?.trim();
      if (!text || text.length > 500 || speech !== ticket || target() !== task) return false;
      const sc = ctx.get?.('sessionController') || ctx.sessionController;
      if (!sc?.prompt) return false;
      const mode = task.running && !/^(?:然后|接着|下一步|做完后|完成后|等你做完|排队)[，,、\s]*/.test(text) ? 'steer' : 'queue';
      // DSH 的 prompt 会按 ID 恢复历史聊天。语音回调不能改绑，也不回退到新建聊天。
      task.pending.add(requestId);
      const reply = await sc.prompt({ sessionId: task.sid, requestId,
        mode, content: [{ type: 'text', text }] }, ticket.controller.signal);
      if (!reply?.accepted) task.pending.delete(requestId);
      diag?.('device-voice mode=' + mode + ' accepted=' + (reply?.accepted === true));
      return reply?.accepted === true;
    } catch {
      task.pending.delete(requestId);
      diag?.('悬浮球：语音指令未能加入当前会话');
      return false;
    } finally { finish(ticket); }
  }
  function reset() {
    // 只停止本次语音发起的轮次，不能取消开启前就存在的任务或同一聊天的手输任务。
    const active = bound;
    if (active?.owned && active.running) {
      void stop(active).then(ok => {
        if (!ok) diag?.('实时操控：退出时未能确认任务已停止');
      });
    }
    finish();
    if (active) releaseScope(active);
    otherDevices.clear();
    bound = undefined;
  }
  return { bind, event, authorized, status, command, reset };
}
module.exports = { createDeviceVoice, bindVoiceScope };
