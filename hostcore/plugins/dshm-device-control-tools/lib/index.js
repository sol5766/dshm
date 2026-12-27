/**
 * 设备操控 Agent 工具（手机 / 折叠屏 / 平板，HDC 调试通道）。
 *
 * 宿主 `hostcore/app/dshm-device-control.cjs` 已经实现：
 *   HDC 授权会话 → uitest dumpLayout / uiInput / snapshot_display / aa start。
 * 本插件只做“工具面 → 本机 HTTP”的薄转发，避免把协议和命令拼装暴露给模型。
 *
 * 约束：
 *   · 仅在手机/折叠屏/平板注册；PC / 2in1 改用原生 CUA（`computer_*`），
 *     不再注册本通道。PC 无线调试操控代码保留在 host 模块里备份，未删除；
 *   · 端口来自宿主记住的上次成功端口；没有时返回可行动提示，让用户先在
 *     「操控设备」里填端口并点授权连接；
 *   · 不向模型暴露任意 shell，只有固定的结构化动作。
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { join } from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';

const name = 'dshm-device-control-tools';
const inject = ['tools'];
const TOOL_PATH = '/dshm-device-control/tool';
const MAX_TEXT = 12000;
class StaleTargetExhausted extends Error {}

async function hostConnection() {
  const home = String(process.env.DSHM_HOME ?? '').trim();
  if (home.length === 0) throw new Error('设备操控不可用：DSHM_HOME 未设置');
  let info;
  try {
    info = JSON.parse(await readFile(join(home, 'host-ready.json'), 'utf8'));
  } catch (error) {
    throw new Error(`设备操控不可用：读不到 host-ready.json（${error instanceof Error ? error.message : String(error)}）`);
  }
  const baseUrl = typeof info.baseUrl === 'string' ? info.baseUrl : '';
  if (baseUrl.length === 0) throw new Error('设备操控不可用：host-ready.json 里没有 baseUrl');
  return { baseUrl: baseUrl.replace(/\/+$/, ''), token: typeof info.token === 'string' ? info.token : '' };
}

function postJson(baseUrl, body, token, signal, timeoutMs = 60000) {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    let request = null;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      fn(value);
    };
    const deadline = setTimeout(() => {
      finish(rejectPromise, new Error('设备操控请求超时，动作结果未知。请先重新观察，不要重复操作。'));
      try { if (request !== null) request.destroy(); } catch (e) { /* ignore */ }
    }, timeoutMs);
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const url = new URL(baseUrl + TOOL_PATH);
    request = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'content-length': payload.length,
        ...(token.length > 0 ? { 'x-dshm-token': token } : {}),
      },
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('error', (error) => finish(rejectPromise, error));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
        // 视觉动作即使部分失败也可能已发出，保留宿主逐步计数，由视觉工具筛选回执字段。
        if ((body.action === 'screen' || body.action === 'actions') && parsed &&
            (parsed.ok !== true || response.statusCode < 200 || response.statusCode >= 300)) {
          finish(resolvePromise, { ...parsed, ok: false });
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300 || parsed === null || parsed.ok !== true) {
          if (body.action === 'tap' && parsed?.code === 'stale_target_exhausted' &&
              parsed.action_sent === false && parsed.conclude_turn === true) {
            finish(rejectPromise, new StaleTargetExhausted());
            return;
          }
          const message = typeof parsed?.error === 'string' ? parsed.error : parsed?.message || `HTTP ${response.statusCode}`;
          const detail = parsed?.sequence ? formatSequence(parsed.sequence)
            : parsed?.follow_up ? formatFollowUp(parsed) : parsed?.action_sent === true
            ? '动作已发出，请重新观察，不要重复操作。' : '';
          finish(rejectPromise, new Error(detail ? `${message}\n${detail}` : message));
          return;
        }
        finish(resolvePromise, parsed);
      });
    });
    request.on('error', (error) => finish(rejectPromise, error));
    request.end(payload);
  });
}

// 给长轨迹和多步操作预留执行时间。具体每批 HDC 的超时、取消由宿主处理。
function requestTimeout(actions) {
  let budget = 60000;
  for (const op of actions || []) {
    budget += 3000;
    if (op?.action === 'stroke' && Array.isArray(op.points)) budget += op.points.length * 1000;
    if (Number.isSafeInteger(op?.duration_ms) && op.duration_ms > 0) budget += op.duration_ms;
  }
  return Math.min(budget, 0x7fffffff);
}

async function call(action, params, exec) {
  const { baseUrl, token } = await hostConnection();
  // 仅信任工具执行上下文，不接受模型参数中的会话或调用标识。
  const session = exec?.agent?.session;
  const origin = { sessionId: session?.id ?? session?.header?.id, callId: exec?.callId };
  return postJson(baseUrl, { action, ...params, origin }, token, exec?.signal, requestTimeout(params.actions));
}

function clip(text) {
  const value = String(text ?? '');
  return value.length > MAX_TEXT ? value.slice(0, MAX_TEXT) + '\n…(截断)' : value;
}

const output = {
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ok: { type: 'boolean', required: true },
      text: { type: 'string', required: true },
    },
  },
  render: (_args, value) => [{ type: 'text', text: value.text }],
};

function okText(text) {
  return { ok: true, text: clip(text) };
}

function failText(error) {
  if (error?.name === 'AbortError') return { ok: false, text: '设备操控请求已取消。已发出的动作可能仍会完成，请重新观察，不要重复操作。' };
  return { ok: false, text: '设备操控失败：' + (error instanceof Error ? error.message : String(error)) };
}

function formatFollowUp(result) {
  const { status, action_sent, verified, page, from_page, button } = result.follow_up;
  return JSON.stringify({
    action_sent: result.action_sent,
    follow_up: { status, action_sent, verified, page, from_page, button },
    elapsed_ms: result.elapsed_ms,
    note: verified ? `已从第${from_page}页自动翻到第${page}页并核验完成。直接向用户回复当前页，结束任务，勿再调用观察或操作工具。`
      : action_sent ? '已派发翻页，结果待核对，只能重新观察页码，勿再次滑动或翻页。'
      : '已滑动，未自动翻页。请重新观察条件和页码，勿重复拖动。',
  });
}

function validBeats(beats) {
  if (!Array.isArray(beats) || beats.length < 2 || beats.length > 6) return false;
  for (const [i, beat] of beats.entries()) {
    if (!beat || typeof beat !== 'object' || Array.isArray(beat) || Object.keys(beat).length !== 2
      || !Number.isSafeInteger(beat.node) || beat.node < 1
      || !Number.isSafeInteger(beat.at_ms) || beat.at_ms < 0 || beat.at_ms > 500) return false;
    const gap = beat.at_ms - (i === 0 ? 0 : beats[i - 1].at_ms);
    if (i === 0 ? gap !== 0 : gap < 85 || gap > 250) return false;
  }
  return true;
}

function formatSequence({ count, duration_ms }) {
  return JSON.stringify({
    sequence: { count, duration_ms, verified: false },
    note: '仅表示已提交，效果未验证。请重新观察，不要重复操作。',
  });
}

function formatNodes(result, offset, limit, full = false, sameSummary) {
  const list = Array.isArray(result.nodes) ? result.nodes : [];
  const bundle = result.window?.bundle || result.bundle;
  const focus = [bundle ? `应用=${bundle}` : '', result.page ? `页面=${result.page}` : ''].filter(Boolean).join(' ').slice(0, 300);
  let header = `${focus ? focus + '\n' : ''}界面节点 ${list.length} 个；snapshotId=${result.snapshotId || ''} capturedAt=${result.capturedAt || 0}`;
  if (result.verification || result.screen_only === true) {
    const { reason, polls, wait_ms, changed, stable, baseline, pictures, trees } = result.verification || {};
    const reasons = {
      target_seen: '已看到完全匹配的目标文字',
      changed_and_stable: '画面变化后已稳定',
      stable: '画面已稳定',
      timeout: '等待超时，结果未确认',
      timeout_no_change: '等待超时，未检测到变化',
      changed_not_stable: '画面变化后尚未稳定',
      target_not_seen: '未看到完全匹配的目标文字',
      window_changed: '前台窗口已切换，请核对当前应用',
      sampled: '已采样，结果待核对',
    };
    const status = Object.hasOwn(reasons, reason) ? reasons[reason] : reasons.sampled;
    if (result.screen_only === true) {
      // 像素回执没有可供点按或翻页的快照，不能进入节点摘要及其防重记录。
      return JSON.stringify({
        screen_only: true,
        verification: { source: 'screen', reason, polls, wait_ms, changed, stable, baseline, pictures, trees },
        note: `${status}。不能确认任务完成。需要坐标时用 device_observe 重新定位，勿重复点击。`,
      });
    }
    header += `\n核验（${polls} 次，${wait_ms} ms）：${status}。画面变化或稳定不代表目标已完成，勿重复点击。`;
  }
  // 只在输出时筛选，行号、分页偏移和连击目标始终指向宿主原始快照。
  const compact = !full && offset === 0;
  // 仅标注宿主在原生控件树中核对过的地址栏，不靠网页文字推断。
  const address = bundle === 'com.huawei.hmos.browser' && Number.isSafeInteger(result.browserAddressNode)
    ? result.browserAddressNode - 1 : -1;
  const groups = [[], [], [], []];
  for (let i = offset; i < (compact ? list.length : Math.min(list.length, offset + limit)); i++) {
    const node = list[i];
    if (compact && String(node.visible) === 'false') continue;
    const name = String(node.text || '').trim() || String(node.label || '').trim();
    if (compact && i === address) groups[0].unshift(i);
    else if (!compact || /slider|seekbar|range|input|textfield|textbox|textarea|edittext|searchfield/i.test(node.type)
        || /^(?:就绪|加载完成|加载成功|[\d.]+%|\d+\s*\/\s*\d+|第\s*\d+\s*页)$/.test(name)) groups[0].push(i);
    else if (name && (node.clickable || /button|tab|heading|switch|checkbox|radio|menuitem/i.test(node.type))) groups[1].push(i);
    else if (name && /cell|columnheader|rowheader|label|status/i.test(node.type)) groups[2].push(i);
    else if (name || node.clickable || /button|switch|checkbox|radio/i.test(node.type)) groups[3].push(i);
  }

  const quote = (value, max) => JSON.stringify(String(value || '').slice(0, max));
  let remaining = MAX_TEXT - header.length - 260;
  const rows = [];
  let next = list.length;
  for (const i of groups.flat()) {
    if (rows.length === limit) { next = Math.min(next, i); continue; }
    const n = list[i];
    const text = (compact && !String(n.text || '').trim() ? '' : n.text) || n.label || '(无文本)';
    const label = n.label || n.componentId || '';
    const unavailable = String(n.visible) === 'false' ? ' [不可见]' : String(n.enabled) === 'false' ? ' [禁用]' : '';
    const row = `${i + 1}. ${quote(text, compact ? 96 : 240)} type=${quote(n.type, 120)}`
      + (compact ? '' : ` id=${quote(n.id, 120)}`)
      + (compact && (!label || label === text) ? '' : ` label=${quote(label, compact ? 80 : 240)}`)
      + (String(n.selected) === 'true' ? ' [选中]' : '')
      + (i === address && !unavailable ? ' [原生地址栏，点击此框中心并附 snapshotId]' : '')
      + (unavailable || (n.clickable ? ' [可点击]' : ''))
      + ` @ ${String(n.bounds || '无坐标').slice(0, 100)}`;
    if (row.length + 1 > remaining) {
      if (!compact) break;
      next = Math.min(next, i);
      continue;
    }
    rows.push({ i, row });
    remaining -= row.length + 1;
  }
  if (!compact) next = offset + rows.length;
  if (compact && !rows.length && list.length) return formatNodes(result, 0, limit, true);
  const body = rows.sort((a, b) => a.i - b.i).map(item => item.row).join('\n');
  const repeat = compact && sameSummary?.(body) ? '\n摘要与上次相同，已换用新快照。勿重复已执行的动作。' : '';
  const tail = next < list.length
    ? `\n如缺少目标，使用相同 snapshotId，full=true，offset=${next} 读取原始节点。`
    : compact ? '\n摘要已列完。需要原始节点时用相同 snapshotId 和 full=true。' : '\n已列完。';
  return header + repeat + '\n' + body + tail;
}

// 与 DSH read_image 相同：在写入 tool/result 前提交图片，只把持久附件引用交给模型。
const imageDimensions = { width: { type: 'integer', required: true }, height: { type: 'integer', required: true } };
const visionOutput = {
  schema: {
    ...output.schema,
    properties: {
      ...output.schema.properties,
      image: {
        type: 'object', additionalProperties: false,
        properties: {
          attachmentId: { type: 'string', required: true }, mediaType: { type: 'string', required: true },
          bytes: { type: 'integer', required: true }, ...imageDimensions, name: { type: 'string' },
          originalDimensions: { type: 'object', additionalProperties: false, properties: imageDimensions },
        },
      },
    },
  },
  render(args, value) {
    const content = output.render(args, value);
    if (value.image) content.push({ type: 'image', attachment: value.image });
    return content;
  },
};

async function visualStore(ctx, exec) {
  const agent = exec?.agent;
  const route = agent?.session?.requestHeader?.()?.config;
  const provider = route?.provider ?? agent?.options?.provider;
  const model = route?.model ?? agent?.options?.model;
  const store = ctx.get('attachments');
  if (!provider || !model || !store) return null;
  const info = await ctx.get('llm')?.resolveModelInfo(provider, model, exec.signal);
  return info?.inputModalities?.includes('image') ? store : null;
}

async function saveScreen(store, image) {
  const { mediaType, data } = image;
  const limits = store.imageLimits;
  const cap = Math.min(limits.maxImageBytes, limits.maxMessageImageBytes);
  if (!limits.mediaTypes.includes(mediaType) || typeof data !== 'string' || !data.length ||
      data.length > 4 * Math.ceil(cap / 3)) return null;
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > cap || bytes.toString('base64') !== data) return null;
  return store.saveImage({ data: bytes, mediaType, name: mediaType === 'image/png' ? 'screen.png' : 'screen.jpg' });
}

async function visualCall(ctx, action, args, exec) {
  const store = await visualStore(ctx, exec).catch(() => null);
  if (!store) return failText(new Error('当前模型或附件服务不支持视觉，未操作。请改用 device_observe。'));
  let result;
  try {
    result = await call(action, args, exec);
  } catch {
    return failText(new Error(action === 'actions'
      ? '未收到动作回执，派发状态未知。重新观察，禁止重放。'
      : '截图失败，请改用 device_observe。'));
  }
  const receipt = { ok: result.ok };
  const reason = [result.reason, result.code].find(v => typeof v === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(v));
  if (reason) receipt.reason = reason;
  if (action === 'actions') {
    receipt.executed = Number.isSafeInteger(result.executed) ? result.executed : null;
    receipt.total = args.actions.length;
    receipt.action_sent = typeof result.action_sent === 'boolean' ? result.action_sent : null;
    const stroke = result.stroke;
    if (Number.isSafeInteger(stroke?.confirmed) && Number.isSafeInteger(stroke.total)) {
      receipt.stroke = { confirmed: stroke.confirmed, total: stroke.total };
      if (['timeout', 'ack', 'transport', 'interrupted', 'cancelled'].includes(stroke.detail)) {
        receipt.stroke.detail = stroke.detail;
      }
    }
    if (reason || receipt.executed !== receipt.total) receipt.note = receipt.action_sent === false
      ? '未派发动作。请核对失败原因。' : '按实际执行数核对结果，勿重复已派发的动作。';
  }
  const { frameId, width, height } = result;
  let image;
  if (result.image && frameId && Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0) {
    image = await saveScreen(store, result.image).catch(() => null);
  }
  if (!image) {
    if (reason === 'screen_window' && !receipt.action_sent) {
      receipt.screen = '当前窗口无法截图。可直接 device_launch、device_key，或用 device_observe 读取控件后 device_tap，不要重复截图。';
    } else if (reason === 'realtime_exit') {
      receipt.screen = '此处是实时操控退出按钮，未点击。请看全屏重新定位，系统任务栏在应用窗口外。';
    } else if (reason === 'invalid_plan') {
      const step = Number.isSafeInteger(result.step) ? '第' + result.step + '步' : '';
      receipt.screen = step + (result.issue === 'stroke_format'
        ? '需至少两个图内整数坐标 [x,y]，仅可另传正整数 duration_ms。'
        : '请核对动作参数及图片坐标。') + '可用原 frameId 修正。';
    } else if (reason === 'request_too_large') {
      receipt.screen = '请求超过 1 MiB，请减少本轮动作或点数。';
    } else {
      receipt.screen = '无可用截图，请重新 device_screen 或改用 device_observe，勿使用旧坐标。';
    }
    return { ok: false, text: JSON.stringify(receipt) };
  }
  Object.assign(receipt, { frameId, width, height });
  receipt.coordinates = '左上原点，图片像素';
  if (image.width !== width || image.height !== height) {
    receipt.coordinates += ` x × ${width}/${image.width}, y × ${height}/${image.height}.`;
  }
  return { ok: result.ok, text: JSON.stringify(receipt), image };
}

function registerVisionTools(ctx) {
  const integer = { type: 'integer' };
  const edge = { ...integer, required: true };
  ctx.tools.register(defineTool({
    name: 'device_screen',
    description: '查看全屏，含桌面与系统任务栏。普通截图传 {}。放大时传上张图的 frameId 和 region。',
    parameters: {
      frameId: { type: 'string' },
      wait_ms: { type: 'integer', description: '仅加载时用，最小取图间隔 0–3000 毫秒' },
      region: {
        type: 'object', additionalProperties: false,
        properties: { left: edge, top: edge, right: edge, bottom: edge },
      },
    },
    output: visionOutput,
    async execute(args, exec) {
      const frameId = args.frameId?.trim() || undefined;
      const r = args.region;
      if ((frameId || r) && (!r || !frameId ||
          r.left < 0 || r.top < 0 || r.left >= r.right || r.top >= r.bottom)) {
        return failText(new Error('放大需同时传 frameId 和有效 region，查看全屏请传空对象'));
      }
      return visualCall(ctx, 'screen', { ...args, frameId }, exec);
    },
  }));
  ctx.tools.register(defineTool({
    name: 'device_actions',
    description: '按最新图片像素顺序执行同屏动作，自动回图。可合并点击、输入、回车或多笔绘制。敏感操作先确认。',
    parameters: {
      frameId: { type: 'string', required: true },
      actions: {
        type: 'array', required: true,
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            action: { type: 'string', required: true, enum: ['click', 'double_click', 'right_click', 'move',
              'long_press', 'scroll', 'drag', 'stroke', 'key', 'hotkey', 'type'] },
            points: { type: 'array', items: { type: 'array', items: integer },
              description: 'stroke 传完整轨迹，至少两个 [x,y]。自动分段，段间抬手，需支持手指绘图。' },
            x: integer, y: integer, dx: integer, dy: { ...integer, description: '滚动位移 dx、dy，正数向右或下浏览' },
            to_x: integer, to_y: integer, duration_ms: { ...integer, description: 'stroke 或 drag 的总移动毫秒数' },
            key: { type: 'string', description: 'ENTER TAB BACK ESC HOME BACKSPACE DELETE SPACE LEFT RIGHT UP DOWN MOVE_HOME END PAGE_UP PAGE_DOWN' },
            keys: { type: 'array', items: { type: 'string' }, description: 'Hotkey, e.g. ["CTRL","A"]' },
            text: { type: 'string', description: 'Text for type' },
          },
        },
      },
    },
    output: visionOutput,
    async execute(args, exec) {
      if (!args.frameId.trim() || !args.actions.length) {
        return failText(new Error('请传最新 frameId 和非空动作列表'));
      }
      return visualCall(ctx, 'actions', { ...args, frameId: args.frameId.trim() }, exec);
    },
  }));
}

function apply(ctx) {
  const form = String(process.env.DSHM_DEVICE_FORM || '').trim().toLowerCase();
  const entryModule = String(process.env.DSHM_ENTRY_MODULE || '').trim().toLowerCase();
  /*
   * 2026-12-16：PC / 2in1 的本机控制改用原生 CUA（computer_*）；
   * HDC 调试通道只保留手机/折叠屏/平板。desktop 不再注册 device_*，
   * PC 无线调试操控代码保留在 hostcore/app/dshm-device-control.cjs 备份。
   * 2026-12-17：非 entry 安装包若上报 desktop（兼容/探测异常）仍注册 device_*，
   * 但 entry 包即便上报 desktop 也绝不注册，避免与 CUA 双份工具并存。
   */
  const handheld = ['phone', 'foldable', 'tablet'].includes(form);
  const desktopFallback = form === 'desktop' && entryModule !== 'entry';
  if (entryModule === 'entry' || (!handheld && !desktopFallback)) {
    return;
  }
  registerVisionTools(ctx);

  // 不缓存布局或复用旧快照。只在同一会话中比较近期摘要，提示模型避免连续空读。
  const summaries = new WeakMap();
  ctx.tools.register(defineTool({
    name: 'device_observe',
    description: '读取控件、行号、物理坐标和 snapshotId。30秒内可用同包同快照翻页。动作后按需等画面或文字，等待时不传快照和分页参数。',
    parameters: {
      bundle: { type: 'string', description: '仅观察此包名对应的前台应用，例如 com.example.app' },
      verify_change: { type: 'boolean', description: '查画面变化和稳定性。screen_only 无坐标，不能确认完成。' },
      until_text: { type: 'string', description: '等待可见文字完全匹配，返回控件树。' },
      snapshotId: { type: 'string', description: '读取同一快照的详情或后续页时填写；省略则重新抓取界面' },
      full: { type: 'boolean', description: '按原始顺序分页，包含空容器、节点 ID 和更长文本，默认 false' },
      offset: { type: 'integer', description: '原始节点的零基偏移，默认0。大于0时自动按原始顺序分页' },
      limit: { type: 'integer', description: '本页节点上限，默认60，最大100' },
    },
    output,
    async execute(args = {}, exec) {
      try {
        const offset = Number.isSafeInteger(args.offset) && args.offset >= 0 ? args.offset : 0;
        const limit = Number.isSafeInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 100) : 60;
        const snapshotId = typeof args.snapshotId === 'string' ? args.snapshotId : '';
        const verify = args.verify_change !== undefined || args.until_text !== undefined;
        if (verify && ['snapshotId', 'full', 'offset', 'limit'].some(k => args[k] !== undefined)) {
          return failText(new Error('等待核验需要新画面，请省略 snapshotId、full、offset 和 limit'));
        }
        if (offset > 0 && !snapshotId) return failText(new Error('翻页需要上一页的 snapshotId'));
        if (args.verify_change !== undefined && typeof args.verify_change !== 'boolean') {
          return failText(new Error('verify_change 必须是布尔值'));
        }
        const target = typeof args.until_text === 'string' ? args.until_text.trim() : '';
        if (args.until_text !== undefined && !target) {
          return failText(new Error('until_text 需要非空目标文字'));
        }
        const params = verify ? { bundle: args.bundle, verify_change: args.verify_change, until_text: target || undefined }
          : { snapshotId, bundle: args.bundle };
        const result = await call('observe', params, exec);
        const session = exec?.agent?.session;
        return okText(formatNodes(result, offset, limit, args.full === true, body => {
          if (snapshotId || !session || typeof session !== 'object') return false;
          const hash = createHash('sha256').update(JSON.stringify([result.bundle, result.window?.id, result.page, body])).digest('hex');
          const prev = summaries.get(session);
          const at = result.capturedAt;
          if (!prev || at >= prev.at) summaries.set(session, { hash, at });
          return prev?.hash === hash && at >= prev.at && at - prev.at < 30000;
        }));
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_tap',
    description: '直接点击可见文字或物理像素坐标，无需截图。文字优先精确匹配。危险操作先确认。',
    parameters: {
      snapshotId: { type: 'string', description: '普通点击省略。需复核应用窗口或连击时传最新控件快照。' },
      text: { type: 'string', description: '目标文字或无障碍标签' },
      x: { type: 'integer', description: '物理像素 x（与 text 二选一）' },
      y: { type: 'integer', description: '物理像素 y（与 text 二选一）' },
      double_click: { type: 'boolean', description: '双击；默认单击，已知双击激活模式除外' },
      beats: {
        type: 'array',
        description: '仅用户明确要求在固定低风险面板连续点按或打节奏时用。2–6次，必传 snapshotId，不能同时传 x/y/text/double_click。',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            node: { type: 'integer', required: true, description: '本次 device_observe 的原始行号，从1开始' },
            at_ms: { type: 'integer', required: true, description: '相对首击毫秒数，首击0，间隔85–250，末击不超过500' },
          },
        },
      },
    },
    output,
    async execute(args, exec) {
      try {
        if (args.snapshotId !== undefined && (typeof args.snapshotId !== 'string' || !args.snapshotId.trim())) {
          return failText(new Error('snapshotId 无效，请重新观察'));
        }
        if (args.beats !== undefined) {
          if (!args.snapshotId || ['x', 'y', 'text', 'double_click'].some(key => args[key] !== undefined)) {
            return failText(new Error('beats 需最新 snapshotId，不能同时传 x/y/text/double_click'));
          }
          if (!validBeats(args.beats)) {
            return failText(new Error('beats 需2–6个正整数行号，首击0ms，间隔85–250ms，末击不超过500ms'));
          }
          const result = await call('tap', { snapshotId: args.snapshotId, beats: args.beats }, exec);
          if (!result.sequence) return failText(new Error('缺少连击回执，请重新观察，不要重复操作'));
          return okText(formatSequence(result.sequence));
        }
        const result = await call('tap', {
          snapshotId: args.snapshotId,
          text: typeof args.text === 'string' ? args.text : undefined,
          x: Number.isInteger(args.x) ? args.x : undefined,
          y: Number.isInteger(args.y) ? args.y : undefined,
          doubleClick: typeof args.double_click === 'boolean' ? args.double_click : undefined,
        }, exec);
        const hit = result.hit ? `（命中“${result.hit}” @ ${result.x},${result.y}）` : '';
        const mode = result.doubleClick === true ? '（双击）' : '';
        return okText(`已点击${mode}${hit}\n${String(result.output || '').trim()}`);
      } catch (error) {
        if (error instanceof StaleTargetExhausted) {
          // DSH 只在工具正常返回时保留本轮结束标记，后续语音仍由收件箱处理。
          exec?.concludeTurn?.();
          return { ok: false, text: '[stale_target_exhausted] 目标连续校验失败，未点击，已停止重试。' };
        }
        return failText(error);
      }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_swipe',
    description: '按方向或起止物理坐标滑动。仅文档条件翻页传 snapshotId 和 anchor_text，坐标须在滑块内，唯一水平滑块拖到端点可省略坐标。follow_up.verified=true 时已翻页，直接报页码。',
    parameters: {
      snapshotId: { type: 'string', description: '文档条件翻页时与 anchor_text 一起使用的最新快照编号' },
      anchor_text: { type: 'string', description: '同一画面中唯一且拖动后位置稳定的文档标题原文，与 snapshotId 成对使用' },
      direction: { type: 'string', enum: ['up', 'down', 'left', 'right'], description: '滑动方向' },
      x1: { type: 'integer', description: '起点 x（显式坐标时必填）' },
      y1: { type: 'integer', description: '起点 y（显式坐标时必填）' },
      x2: { type: 'integer', description: '终点 x（显式坐标时必填）' },
      y2: { type: 'integer', description: '终点 y（显式坐标时必填）' },
    },
    output,
    async execute(args, exec) {
      try {
        const follow = args.snapshotId !== undefined || args.anchor_text !== undefined;
        const coords = [args.x1, args.y1, args.x2, args.y2];
        if (follow && (typeof args.snapshotId !== 'string' || !args.snapshotId.trim()
          || typeof args.anchor_text !== 'string' || !args.anchor_text.trim()
          || (coords.some(v => v !== undefined) && !coords.every(Number.isSafeInteger)))) {
          return failText(new Error('条件翻页需要最新 snapshotId 和 anchor_text，起止坐标需全部提供或全部省略'));
        }
        const result = await call('swipe', {
          snapshotId: args.snapshotId,
          anchor_text: args.anchor_text?.trim(),
          direction: !follow && typeof args.direction === 'string' ? args.direction : undefined,
          x1: Number.isInteger(args.x1) ? args.x1 : undefined,
          y1: Number.isInteger(args.y1) ? args.y1 : undefined,
          x2: Number.isInteger(args.x2) ? args.x2 : undefined,
          y2: Number.isInteger(args.y2) ? args.y2 : undefined,
        }, exec);
        if (result.follow_up) return okText(formatFollowUp(result));
        return okText('已滑动\n' + String(result.output || '').trim());
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_key',
    description: '系统按键，Enter 为回车，Home 为桌面。',
    parameters: {
      name: { type: 'string', required: true, enum: ['Back', 'Home', 'Power', 'Enter'], description: '按键名' },
    },
    output,
    async execute(args, exec) {
      try {
        const result = await call('key', { name: args.name }, exec);
        return okText(`已发送按键 ${args.name}\n${String(result.output || '').trim()}`);
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_input',
    description: '向当前获得焦点的输入框输入单行文本，可含引号或链接。',
    parameters: {
      text: { type: 'string', required: true, description: '要输入的文本' },
    },
    output,
    async execute(args, exec) {
      try {
        const result = await call('input', { text: args.text }, exec);
        return okText(`已输入文本\n${String(result.output || '').trim()}`);
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_apps',
    description: '查本机已安装应用。传近似名或包名片段找候选，留空列全部名称。不会启动。',
    parameters: { query: { type: 'string' } },
    output,
    async execute(args, exec) {
      try {
        const result = await call('apps', { query: args.query }, exec);
        return okText(result.output);
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_launch',
    description: '按应用显示名直接打开已安装的应用。无需先截图或猜包名。',
    parameters: {
      bundle: { type: 'string', required: true, description: '首选桌面名称，如“计算器”。也接受已知包名。' },
      ability: { type: 'string', description: 'Ability 名，可选' },
    },
    output,
    async execute(args, exec) {
      try {
        const result = await call('launch', { bundle: args.bundle, ability: args.ability }, exec);
        return okText(`已尝试拉起 ${result.bundle || args.bundle}\n${String(result.output || '').trim()}`);
      } catch (error) { return failText(error); }
    },
  }));
}

export { apply, inject, name };
