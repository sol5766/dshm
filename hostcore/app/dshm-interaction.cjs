'use strict';

const { randomUUID } = require('node:crypto');

function compact(text) {
  return String(text || '').normalize('NFKC').replace(/[\s，,。!！?？“”"、]/g, '').replace(/\.$/, '');
}

const OFF_EFFORTS = new Set(['off', 'none', 'disabled']);

function reasoningUnavailable() {
  return Object.assign(new Error('当前模型无法关闭思考，跳过快速预测'), { code: 'fast_reasoning_unavailable' });
}

// 在绑定本次请求的适配器上选档，不改用户的模型或会话设置。
async function prepareFastCall(llm, route, signal, maxTokens = 96) {
  const config = { provider: route.provider, model: route.model, maxTokens };
  let selected;
  const call = await llm.prepareCall(config, signal, (controls, info) => {
    if (!info?.reasoning) return controls;
    selected = info.reasoning.efforts?.find(e => OFF_EFFORTS.has(e.id))?.id;
    if (!selected) throw reasoningUnavailable();
    return { ...controls, reasoningEffort: selected };
  });
  signal.throwIfAborted();
  // 旧版宿主可能不调用 configure。允许无推理选项的普通模型，拒绝宿主仍开启的推理。
  const effective = call.config.reasoningEffort;
  if ((selected && effective !== selected) || (effective !== undefined && !OFF_EFFORTS.has(effective))) {
    throw reasoningUnavailable();
  }
  return call;
}

// 读取主会话实际使用的路由。不发送截图、工具或历史消息，超时/取消/非完整 JSON 一律弃用。
async function predict(ctx, sessionId, goal, route, action, signal, onStreamStart) {
  if (!route || !sessionId || signal.aborted) return null;
  const llm = ctx.get?.('llm') || ctx.llm;
  if (!llm?.prepareCall) return null;
  let call;
  try {
    call = await prepareFastCall(llm, route, signal);
  } catch (error) {
    if (error?.code === 'fast_reasoning_unavailable') return null;
    throw error;
  }
  const input = JSON.stringify({ instruction: goal.slice(0, 500), action });
  const messages = [{ id: randomUUID(), role: 'user', source: { kind: 'dshm-interaction' },
    content: [{ type: 'text', text: input }] }];
  const system = '从 instruction 提取当前操作完成后翻页的条件，输出 JSON 对象。when_text 是要求出现的原文（如“就绪”“加载完成”或指定的缩放百分比），page_button 只取“下一页”或“上一页”。滑块位置和等待的状态文字分开，前者不作为文字条件。两项缺少任一项时只输出 null。不要执行操作或解释。';
  let answer = '';
  onStreamStart?.(call.config.reasoningEffort);
  for await (const chunk of call.stream({ ...call.config, messages, system, sessionId, purpose: 'dshm-interaction', signal })) {
    signal.throwIfAborted();
    if (chunk.type === 'reasoning-delta' && chunk.text) return null;
    if (chunk.type === 'text-delta') answer += chunk.text;
    if (answer.length > 256 || chunk.type === 'tool-call-delta') return null;
    if (chunk.type === 'finish') return chunk.reason?.kind === 'stop' ? JSON.parse(answer) : null;
  }
  return null;
}

// 明确的预览翻页指令才有资格走快捷分支。预测只能补全条件，不能扩大用户给的权限。
function pageIntent(text) {
  const t = compact(text);
  if (/[?？]/.test(text) || !/(预览|文档|阅读|幻灯片|PDF|缩放)/i.test(t) || /别|不|禁止|拒绝|勿|无需|无须|仅|避免|暂停|暂缓|取消|等一下|停止|算了|改成|还是|或者|如果|吗|怎么|如何|是否|提交|授权|支付|发送|删除|购买|密码|登录|表单|下单|确认/.test(t)) return null;
  const page = t.match(/下一页|上一页/g);
  if (page?.length !== 1 || !/(?:然后|再|接着|点(?:击)?(?:一下)?|翻到|切到|进入|打开|前往|转到)(?:上一页|下一页)$/.test(t)) return null;
  if (/能否|可否|能不能|如何|为什么|请问|举例|解释/.test(t)) return null;
  const values = t.match(/\d+(?:\.\d+)?%|加载完成|加载成功|就绪/g);
  if (values?.length !== 1) return null;
  return { page_button: page[0], when_text: values[0] };
}

function accepts(intent, candidate) {
  return candidate?.page_button === intent.page_button && candidate.when_text === intent.when_text;
}

function pageNumber(raw) {
  const pages = (raw?.lines || []).map(l => String(l.text || '').normalize('NFKC').replace(/\s/g, ''))
    .map(t => /^(?:第)?(\d{1,5})(?:页|\/(\d{1,5}))$/.exec(t)).filter(Boolean);
  return pages.length === 1 ? Number(pages[0][1]) : 0;
}

// 按两次采样的开始时刻计时。慢设备上一帧没回来就不启动下一帧，避免请求堆积。
function sampleDelay(polls, changed, readMs = 0) {
  const interval = polls === 0 ? 80 : changed ? 120 : Math.min(320, 80 + 60 * polls);
  return Math.max(24, interval - Math.max(0, readMs));
}

module.exports = { pageIntent, pageNumber, accepts, predict, sampleDelay };
