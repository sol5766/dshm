'use strict';
/*
 * DSHM Fast Pilot（P2-1 MVP，仅 entry / 2in1）。
 *
 * 目标：对“点击/输入/按键/滚动”这类明确短指令，用一次截图 + 一次 llm.stream
 * 让模型输出 1-3 个 computer_actions 原子动作，直接走现有 CUA 端点（同一门禁/敏感检查/
 * 动作新鲜度/command_id），减少 DSH Agent 多轮工具调用往返；复杂/歧义/危险任务一律
 * 返回 escalate，由伴随模式回退到正常 DSH Agent 会话。
 *
 * 约束：
 *   · 不新增系统权限、不改核心 zip；
 *   · 只调用现有 /dshm-computer-control/tool（computer_get_state / computer_actions）；
 *   · 不绕过 companionGate / 敏感应用 / shot_seq / 动作 guard / verify 契约；
 *   · 模型侧只接受简单动作 DSL；未知/非法输出一律升级。
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

let live = null;
try { live = require('./dshm-live-vision.cjs'); } catch { live = null; }

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const FAST_MAX_ACTIONS = 3;
const FAST_MAX_ROUNDS = 2;
const FAST_REQUEST_TIMEOUT_MS = 45000;
const FAST_CUA_TIMEOUT_MS = 45000;
const FAST_ALLOWED_KINDS = new Set(['click', 'scroll', 'type', 'paste', 'key', 'wait']);

const FAST_SYSTEM = [
  '你是 DSHM Fast Pilot，只处理用户当前的简单桌面操作。',
  '你只能看到本轮附带的一张当前屏幕截图；坐标使用截图 image 坐标（左上角 0,0，x 向右、y 向下）。',
  '只输出一个 JSON 对象，不要 Markdown、代码块或任何解释。格式三选一：',
  '1) {"type":"actions","actions":[{"kind":"click","target":{"x":100,"y":200}},{"kind":"type","text":"hello"}],"done":true,"say":"已完成"}',
  '2) {"type":"reply","say":"直接回答，不超过两句话"}',
  '3) {"type":"escalate","reason":"需要更多步骤/信息或无法确定"}',
  'actions 只允许 1-3 步，kind 仅 click / scroll / type / paste / key / wait；click/scroll 必须带 target:{x,y} 且在图内；type/paste/key 必须带 text；wait 可带 timeout_ms。',
  '只有一眼就能确定目标坐标的简单操作才输出 actions；涉及删除、支付、发送、授权、登录、密码、关闭未保存内容、多应用/文件/终端/浏览器/复杂规划、目标不确定或截图看不清时，必须输出 escalate。',
  '若本轮动作完成后任务就结束，done 设为 true 并在 say 用一句中文说明结果；若还需要下一轮查看新截图，done 设为 false。',
].join('\n');

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function truncate(text, max) {
  const value = String(text === undefined || text === null ? '' : text);
  if (value.length <= max) return value;
  return value.slice(0, max) + '…';
}

/** 基础指令直通：打开/启动/切换已知应用无需截屏或模型识别。 */
function parseDirectOpenApp(text) {
  const value = String(text || '').trim().replace(/[。！!？?]+$/u, '');
  const match = value.match(/^(?:请|帮我|麻烦)?(?:打开|启动|运行|切到|切换到|切回|回到)(?:一下|下)?\s*([^\s，。,；;：:]{1,16}?)(?:应用|软件|程序|吧)?$/u);
  if (match === null) return '';
  const name = match[1].trim().replace(/["“”']/g, '');
  if (name.length === 0 || name === '桌面') return '';
  if (/搜索|查找|输入|点击|然后|并|之后|文件|网页|网站|了吗|没有/.test(value)) return '';
  return name;
}

/**
 * 基础输入/回车直通：不调用视觉模型识别截图，只在定位输入焦点所需时取一帧新鲜画面后直接执行。
 * 返回 { kind: 'type'|'enter'|'type_enter', text?: string } 或 null。
 */
function parseDirectBasicAction(text) {
  const value = String(text || '').trim().replace(/[。！!]+$/, '');
  if (value.length === 0) return null;
  if (/^(?:请|帮我)?(?:按|按下|敲|点)?(?:一下)?回车(?:键)?$/u.test(value)) return { kind: 'enter' };
  const typed = value.match(/^(?:请|帮我)?(?:在输入框)?(?:输入|填写|键入|打字)(?:文字|内容)?[：:]?\s*(.+)$/u);
  if (typed === null) return null;
  let body = typed[1].trim();
  let enter = false;
  const withEnter = body.match(/^(.+?)(?:然后|再|并)?(?:按)?回车$/u);
  if (withEnter !== null) { body = withEnter[1].trim(); enter = true; }
  if (body.length >= 2 && ((body.startsWith('"') && body.endsWith('"'))
    || (body.startsWith('“') && body.endsWith('”')))) {
    body = body.slice(1, -1).trim();
  }
  if (body.length === 0 || body.length > 200 || /[\r\n]/.test(body)) return null;
  if (/(点击|打开|切换|搜索|查找|关闭|退出|删除|发送|支付|转账|密码|验证码|授权|登录)/.test(body)) return null;
  return enter ? { kind: 'type_enter', text: body } : { kind: 'type', text: body };
}

/** 只对短、明确、非数据/文件/云端的桌面动作短指令尝试 Fast Pilot；其余直接走 DSH Agent。 */
function shouldTryFastPilot(text) {
  if (parseDirectOpenApp(text).length > 0 || parseDirectBasicAction(text) !== null) return true;
  const value = String(text || '').trim();
  if (value.length === 0 || value.length > 80) return false;
  if (/[\r\n`]/.test(value)) return false;
  if (/(代码|文件|文件夹|目录|终端|命令|脚本|浏览器|网页|网站|搜索|查找|分析|总结|翻译|解释|文档|表格|邮件|下载|上传|安装|卸载|删除|移除|支付|付款|转账|发送|发布|授权|登录|密码|验证码|订单|购买|订阅|聊天记录|内存|磁盘)/.test(value)) {
    return false;
  }
  return /(点击|点一下|点开|按下|按键|输入|填写|粘贴|滚动|回车|选择|勾选|打开|切换|关闭|返回|回到|最大化|最小化|全屏)/.test(value);
}

/** 从模型回复提取并校验 Fast Pilot JSON 计划；任何不确定都返回 escalate。 */
function parseFastPlan(text) {
  const raw = String(text || '').trim();
  if (raw.length === 0) return { type: 'escalate', reason: 'empty_model_output' };
  let candidate = raw;
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence !== null) candidate = fence[1].trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return { type: 'escalate', reason: 'invalid_json' };
  let obj = null;
  try { obj = JSON.parse(candidate.slice(start, end + 1)); } catch { return { type: 'escalate', reason: 'invalid_json' }; }
  if (!isPlainObject(obj)) return { type: 'escalate', reason: 'invalid_json' };
  const type = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';
  if (type === 'reply') {
    return { type: 'reply', say: truncate(typeof obj.say === 'string' ? obj.say.trim() : '', 500) };
  }
  if (type === 'escalate') {
    return { type: 'escalate', reason: truncate(typeof obj.reason === 'string' ? obj.reason.trim() : 'model_escalated', 200) };
  }
  if (type !== 'actions') return { type: 'escalate', reason: 'unknown_plan_type' };
  const source = Array.isArray(obj.actions) ? obj.actions.slice(0, FAST_MAX_ACTIONS) : [];
  if (source.length === 0) return { type: 'escalate', reason: 'empty_actions' };
  const actions = [];
  for (const step of source) {
    if (!isPlainObject(step) || typeof step.kind !== 'string') return { type: 'escalate', reason: 'invalid_action' };
    const kind = step.kind.trim().toLowerCase();
    if (!FAST_ALLOWED_KINDS.has(kind)) return { type: 'escalate', reason: 'unsupported_action' };
    const action = { kind };
    if (step.target !== undefined) {
      if (!isPlainObject(step.target)) return { type: 'escalate', reason: 'invalid_target' };
      const x = Number(step.target.x);
      const y = Number(step.target.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { type: 'escalate', reason: 'invalid_target' };
      action.target = { x: Math.round(x), y: Math.round(y) };
    }
    if (step.text !== undefined) action.text = String(step.text);
    if (step.scroll_direction !== undefined) action.scroll_direction = String(step.scroll_direction);
    if (step.scroll_amount !== undefined) action.scroll_amount = Number(step.scroll_amount);
    if (step.click_count !== undefined) action.click_count = Number(step.click_count);
    if (step.timeout_ms !== undefined) action.timeout_ms = Number(step.timeout_ms);
    if (step.stop_if_changed === true) action.stop_if_changed = true;
    actions.push(action);
  }
  return {
    type: 'actions',
    actions,
    done: obj.done === true,
    say: truncate(typeof obj.say === 'string' ? obj.say.trim() : '', 500),
  };
}

function serviceOf(ctx, name) {
  try {
    if (ctx && typeof ctx.get === 'function') {
      const found = ctx.get(name);
      if (found) return found;
    }
  } catch { /* ignore */ }
  return ctx ? ctx[name] || null : null;
}

function toolsError(message, code) {
  const error = new Error(String(message || code || 'fast pilot error'));
  error.code = String(code || 'fast_pilot_error');
  return error;
}

function callCuaTool(home, tool, args, timeoutMs) {
  const endpoint = live && typeof live.readHostReady === 'function' ? live.readHostReady(home) : null;
  if (endpoint === null || !isPlainObject(endpoint) || typeof endpoint.token !== 'string') {
    return Promise.reject(toolsError('宿主端口或 host token 不可用', 'not_ready'));
  }
  const payload = JSON.stringify({ tool, args: isPlainObject(args) ? args : {} });
  return new Promise((resolve, reject) => {
    const request = http.request({
      host: '127.0.0.1',
      port: endpoint.port,
      path: '/dshm-computer-control/tool',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
        'x-dshm-token': endpoint.token,
      },
    }, (response) => {
      const chunks = [];
      let bytes = 0;
      response.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > 2 * 1024 * 1024) { request.destroy(); return; }
        chunks.push(chunk);
      });
      response.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { parsed = null; }
        if (!isPlainObject(parsed)) {
          reject(toolsError(`CUA ${tool} 返回无法解析的响应`, 'action_failed'));
          return;
        }
        if (parsed.ok === true) {
          resolve(isPlainObject(parsed.data) ? parsed.data : {});
          return;
        }
        const error = toolsError(typeof parsed.message === 'string' && parsed.message.length > 0
          ? parsed.message : String(parsed.code || 'action_failed'), typeof parsed.code === 'string' ? parsed.code : 'action_failed');
        error.actionSent = parsed.action_sent === true;
        reject(error);
      });
    });
    request.setTimeout(timeoutMs, () => {
      request.destroy(toolsError(`CUA ${tool} 在 ${timeoutMs}ms 内未应答`, 'timeout'));
    });
    request.on('error', (error) => {
      if (error && typeof error.code === 'string' && error.code === 'fast_pilot_error') { reject(error); return; }
      reject(toolsError(`CUA ${tool} 请求失败：${truncate(String(error && error.message ? error.message : error), 160)}`, 'action_failed'));
    });
    request.end(payload);
  });
}

function registerFastPilot(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' && opts.home.length > 0 ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') {
    diag('Fast Pilot：ctx.webServer 不可用，跳过注册');
    return null;
  }
  if (home.length === 0) {
    diag('Fast Pilot：home 为空，跳过注册');
    return null;
  }
  const supported = live && typeof live.liveVisionSupported === 'function'
    ? live.liveVisionSupported(process.env) : false;
  let activeController = null;
  let running = false;
  let lastOutcome = '';
  /* 进程内由 main.js 注入 CUA 直连执行器；无注入时保留 loopback HTTP 兼容。 */
  const invokeTool = typeof opts.callTool === 'function'
    ? (tool, args) => opts.callTool(tool, args)
    : (tool, args, timeout) => callCuaTool(home, tool, args, timeout);

  function hostTokenOk(request) {
    const expected = (live && typeof live.readHostReady === 'function' ? live.readHostReady(home) : null) || {};
    const supplied = live && typeof live.requestTokenFrom === 'function' ? live.requestTokenFrom(request) : '';
    return live && typeof live.constantTimeEqual === 'function'
      ? live.constantTimeEqual(expected.token, supplied) : false;
  }

  async function streamPlan(llm, model, attachment, promptText, signal) {
    const messages = [{ role: 'user', content: [
      { type: 'text', text: promptText },
      { type: 'image', attachment },
    ] }];
    const request = {
      provider: model.provider,
      model: model.model,
      system: FAST_SYSTEM,
      messages,
      temperature: 0,
      maxTokens: 400,
    };
    if (typeof model.reasoningEffort === 'string' && model.reasoningEffort.length > 0) {
      request.reasoningEffort = model.reasoningEffort;
    }
    if (signal) request.signal = signal;
    let textOut = '';
    let finishKind = '';
    let finishReason = '';
    for await (const chunk of llm.stream(request)) {
      if (!isPlainObject(chunk)) continue;
      const type = typeof chunk.type === 'string' ? chunk.type : '';
      if (type === 'text-delta' && typeof chunk.text === 'string') {
        textOut += chunk.text;
        continue;
      }
      if (type === 'usage') continue;
      if (type === 'finish') {
        const reason = isPlainObject(chunk.reason) ? chunk.reason : {};
        finishKind = typeof reason.kind === 'string' ? reason.kind : 'completed';
        const failure = isPlainObject(reason.failure) ? reason.failure : null;
        finishReason = failure && typeof failure.code === 'string' ? failure.code
          : (typeof reason.code === 'string' ? reason.code : finishKind);
      }
    }
    if (finishKind === 'error' || finishKind === 'aborted') {
      throw toolsError(`Fast Pilot 模型未完成：${finishKind}（${finishReason || 'unknown'}）`, finishKind === 'aborted' ? 'aborted' : 'model_failed');
    }
    return textOut.trim();
  }

  async function runInternal(input, externalSignal) {
    const text = isPlainObject(input) && typeof input.text === 'string' ? input.text.trim() : '';
    if (text.length === 0) throw toolsError('text 不能为空', 'invalid_request');
    if (text.length > 80) return { status: 'escalate', reason: 'too_long' };
    if (!supported) return { status: 'escalate', reason: 'unsupported' };
    if (running) return { status: 'busy' };
    const directApp = parseDirectOpenApp(text);
    if (directApp.length > 0) {
      const directAt = Date.now();
      try {
        await invokeTool('computer_get_state', { app_ref: { name: directApp }, skip_window_layout: true }, FAST_CUA_TIMEOUT_MS);
        lastOutcome = 'done';
        return { status: 'done', say: '已打开' + directApp, direct: true, elapsedMs: Date.now() - directAt };
      } catch (error) {
        if (error && error.code === 'permission_needed') throw error;
        diag(`Fast Pilot：基础打开失败 ${truncate(String(error && error.message ? error.message : error), 160)}`);
        return { status: 'escalate', reason: 'direct_open_failed', detail: truncate(String(error && error.message ? error.message : error), 160) };
      }
    }
    const directBasic = parseDirectBasicAction(text);
    if (directBasic !== null) {
      const directAt = Date.now();
      try {
        /* CUA 动作契约要求画面新鲜度；这里只取帧不送模型识别，省掉一次视觉模型往返。 */
        const stateData = await invokeTool('computer_get_state', { include_screenshot: true }, FAST_CUA_TIMEOUT_MS);
        const shotSeq = Number(stateData && stateData.shot_seq) || 0;
        if (!(shotSeq > 0)) return { status: 'escalate', reason: 'no_screenshot', detail: 'direct_basic_no_shot' };
        if (directBasic.kind === 'enter') {
          await invokeTool('computer_key', { text: 'Enter', shot_seq: shotSeq, max_age_ms: 15000 }, FAST_CUA_TIMEOUT_MS);
          lastOutcome = 'done';
          return { status: 'done', say: '已按回车', direct: true, elapsedMs: Date.now() - directAt };
        }
        const actions = [{ kind: 'type', text: directBasic.text }];
        if (directBasic.kind === 'type_enter') actions.push({ kind: 'key', text: 'Enter' });
        await invokeTool('computer_actions', {
          actions,
          shot_seq: shotSeq,
          max_age_ms: 15000,
          command_id: `fast-direct-${randomUUID()}`,
        }, FAST_CUA_TIMEOUT_MS);
        lastOutcome = 'done';
        return { status: 'done', say: directBasic.kind === 'type_enter' ? '已输入并回车' : '已输入文字', direct: true, elapsedMs: Date.now() - directAt };
      } catch (error) {
        if (error && error.code === 'permission_needed') throw error;
        diag(`Fast Pilot：基础输入失败 ${truncate(String(error && error.message ? error.message : error), 160)}`);
        return { status: 'escalate', reason: 'direct_basic_failed', detail: truncate(String(error && error.message ? error.message : error), 160) };
      }
    }
    const llm = serviceOf(ctx, 'llm');
    if (!llm || typeof llm.stream !== 'function') return { status: 'escalate', reason: 'not_ready' };
    const attachments = serviceOf(ctx, 'attachments');
    if (!attachments || typeof attachments.saveImage !== 'function') return { status: 'escalate', reason: 'attachments_unavailable' };
    let model = null;
    try {
      model = await live.resolveLiveModel(ctx, diag);
    } catch (error) {
      diag(`Fast Pilot：模型解析失败 ${truncate(String(error && error.message ? error.message : error), 160)}`);
      return { status: 'escalate', reason: 'model_unavailable' };
    }
    if (!model || model.supportsImage === false) return { status: 'escalate', reason: 'image_unsupported' };
    const controller = new AbortController();
    activeController = controller;
    running = true;
    const onAbort = () => { try { controller.abort(); } catch { /* ignore */ } };
    if (externalSignal && typeof externalSignal.addEventListener === 'function') {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onAbort, { once: true });
    }
    const startedAt = Date.now();
    const maxRounds = Math.min(FAST_MAX_ROUNDS, Math.max(1, Math.round(Number(input.maxRounds) || FAST_MAX_ROUNDS)));
    const actionLog = [];
    try {
      for (let round = 0; round < maxRounds; round += 1) {
        if (controller.signal.aborted) return { status: 'cancelled', elapsedMs: Date.now() - startedAt };
        let stateData;
        try {
          stateData = await invokeTool('computer_get_state', { include_screenshot: true }, FAST_CUA_TIMEOUT_MS);
        } catch (error) {
          if (error && error.code === 'permission_needed') throw error;
          return { status: 'escalate', reason: 'observe_failed', detail: truncate(String(error && error.message ? error.message : error), 160) };
        }
        const shotPath = typeof stateData.screenshot_path === 'string' ? stateData.screenshot_path : '';
        const shotSeq = Number(stateData.shot_seq) || 0;
        const capture = isPlainObject(stateData.capture) ? stateData.capture : {};
        if (shotPath.length === 0 || shotSeq <= 0) {
          return { status: 'escalate', reason: 'no_screenshot' };
        }
        let bytes = 0;
        try { bytes = fs.statSync(shotPath).size; } catch { bytes = 0; }
        if (!(bytes > 0) || bytes > MAX_IMAGE_BYTES) return { status: 'escalate', reason: 'bad_screenshot' };
        let attachment = null;
        try {
          const data = fs.readFileSync(shotPath);
          attachment = await attachments.saveImage({
            data,
            mediaType: typeof capture.mime_type === 'string' && capture.mime_type.length > 0 ? capture.mime_type : 'image/jpeg',
            name: 'fast-pilot-shot.jpg',
          });
        } catch (error) {
          return { status: 'escalate', reason: 'attachment_failed', detail: truncate(String(error && error.message ? error.message : error), 160) };
        }
        const width = Math.round(Number(capture.width) || 0);
        const height = Math.round(Number(capture.height) || 0);
        const promptText = `用户指令：${truncate(text, 80)}\n截图尺寸：${width && height ? `${width}x${height}` : '以图片为准'}（image 坐标，0<=x<宽, 0<=y<高）\n`
          + (actionLog.length > 0 ? `此前已执行动作：${actionLog.join('；')}\n` : '')
          + '请只输出 JSON。';
        let modelText = '';
        try {
          modelText = await streamPlan(llm, model, attachment, promptText, controller.signal);
        } catch (error) {
          if (error && error.code === 'aborted' || controller.signal.aborted) {
            return { status: 'cancelled', elapsedMs: Date.now() - startedAt };
          }
          return { status: 'escalate', reason: 'model_failed', detail: truncate(String(error && error.message ? error.message : error), 160) };
        }
        if (controller.signal.aborted) return { status: 'cancelled', elapsedMs: Date.now() - startedAt };
        const plan = parseFastPlan(modelText);
        if (plan.type === 'escalate') {
          return { status: 'escalate', reason: plan.reason || 'model_escalated', elapsedMs: Date.now() - startedAt };
        }
        if (plan.type === 'reply') {
          lastOutcome = 'replied';
          return { status: 'replied', say: plan.say, elapsedMs: Date.now() - startedAt, rounds: round + 1 };
        }
        let executed;
        try {
          executed = await invokeTool('computer_actions', {
            actions: plan.actions,
            shot_seq: shotSeq,
            command_id: `fast-${randomUUID()}`,
          }, FAST_CUA_TIMEOUT_MS);
        } catch (error) {
          const actionSent = error && error.actionSent === true;
          const message = truncate(String(error && error.message ? error.message : error), 300);
          diag(`Fast Pilot：动作执行失败 code=${error && error.code ? error.code : 'error'} actionSent=${actionSent ? 1 : 0}`);
          if (actionSent) {
            lastOutcome = 'error';
            return { status: 'error', actionSent: true, code: error && error.code ? error.code : 'action_failed', message, elapsedMs: Date.now() - startedAt };
          }
          return { status: 'escalate', reason: 'action_failed', detail: message, elapsedMs: Date.now() - startedAt };
        }
        const stepCount = Array.isArray(executed.steps) ? executed.steps.length : plan.actions.length;
        actionLog.push(`${plan.actions.map((item) => item.kind).join('+')}×${stepCount}`);
        if (plan.done === true) {
          lastOutcome = 'done';
          return { status: 'done', say: plan.say || '已完成', steps: stepCount, rounds: round + 1, elapsedMs: Date.now() - startedAt };
        }
        if (round + 1 >= maxRounds) {
          return { status: 'escalate', reason: 'max_rounds', elapsedMs: Date.now() - startedAt };
        }
      }
      return { status: 'escalate', reason: 'no_result', elapsedMs: Date.now() - startedAt };
    } catch (error) {
      diag(`Fast Pilot：运行异常 ${truncate(String(error && error.message ? error.message : error), 160)}`);
      return { status: 'escalate', reason: 'internal', elapsedMs: Date.now() - startedAt };
    } finally {
      if (externalSignal && typeof externalSignal.removeEventListener === 'function') {
        externalSignal.removeEventListener('abort', onAbort);
      }
      if (activeController === controller) activeController = null;
      running = false;
    }
  }

  const snapshot = () => ({
    ok: true,
    supported,
    running,
    lastOutcome,
    updatedAt: Date.now(),
  });

  try {
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-fast-pilot/status',
      auth: 'anonymous',
      handler: async (request, response) => {
        if (live && typeof live.isLoopbackRequest === 'function' && !live.isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
        if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
        if (request.method !== 'GET') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
        sendJson(response, 200, snapshot());
      },
    });
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-fast-pilot/run',
      auth: 'anonymous',
      handler: async (request, response) => {
        if (live && typeof live.isLoopbackRequest === 'function' && !live.isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
        if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
        if (request.method !== 'POST') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
        if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
          sendJson(response, 415, { ok: false, code: 'content_type' }); return;
        }
        let body;
        try {
          body = live && typeof live.readJsonBody === 'function'
            ? await live.readJsonBody(request, 16 * 1024)
            : JSON.parse('{}');
        } catch (error) {
          sendJson(response, 400, { ok: false, code: 'invalid_request', message: truncate(String(error && error.message ? error.message : error), 160) });
          return;
        }
        try {
          const outcome = await runInternal(body, undefined);
          const status = outcome.status === 'error' ? 200 : outcome.status === 'busy' ? 409 : 200;
          sendJson(response, status, { ok: outcome.status !== 'error' && outcome.status !== 'busy', ...outcome });
        } catch (error) {
          const code = error && typeof error.code === 'string' && error.code.length > 0 ? error.code : 'internal';
          sendJson(response, code === 'invalid_request' ? 400 : 200, {
            ok: false,
            code,
            message: truncate(String(error && error.message ? error.message : error), 300),
          });
        }
      },
    });
  } catch (error) {
    diag('Fast Pilot：路由注册失败 ' + String(error && error.message ? error.message : error));
    return null;
  }

  diag(`Fast Pilot：已注册 supported=${supported}`);
  return {
    supported,
    run: (input, signal) => runInternal(input || {}, signal),
    cancel: () => {
      const controller = activeController;
      if (controller !== null) {
        try { controller.abort(); } catch { /* ignore */ }
      }
    },
    status: snapshot,
    dispose: () => {
      const controller = activeController;
      if (controller !== null) {
        try { controller.abort(); } catch { /* ignore */ }
      }
    },
  };
}

function sendJson(response, code, body) {
  const text = JSON.stringify(body);
  response.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

module.exports = {
  registerFastPilot,
  parseDirectOpenApp,
  parseDirectBasicAction,
  shouldTryFastPilot,
  parseFastPlan,
  FAST_SYSTEM,
};
