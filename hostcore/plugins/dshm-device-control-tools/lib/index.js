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
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { join } from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';

const name = 'dshm-device-control-tools';
const inject = ['tools'];
const TOOL_PATH = '/dshm-device-control/tool';
const MAX_TEXT = 12000;

async function hostBaseUrl() {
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
  return baseUrl.replace(/\/+$/, '');
}

async function hostToken() {
  const home = String(process.env.DSHM_HOME ?? '').trim();
  if (home.length === 0) return '';
  try {
    const info = JSON.parse(await readFile(join(home, 'host-ready.json'), 'utf8'));
    return typeof info.token === 'string' ? info.token : '';
  } catch { return ''; }
}

function postJson(baseUrl, body, token, timeoutMs = 60000) {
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
      finish(rejectPromise, new Error('设备操控请求超时（宿主无响应）'));
      try { if (request !== null) request.destroy(); } catch (e) { /* ignore */ }
    }, timeoutMs);
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const url = new URL(baseUrl + TOOL_PATH);
    request = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': payload.length,
        ...(token.length > 0 ? { 'x-dshm-token': token } : {}),
      },
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
        if (response.statusCode < 200 || response.statusCode >= 300 || parsed === null || parsed.ok !== true) {
          const message = parsed && typeof parsed.error === 'string' ? parsed.error : `HTTP ${response.statusCode}`;
          finish(rejectPromise, new Error(message));
          return;
        }
        finish(resolvePromise, parsed);
      });
    });
    request.on('error', (error) => finish(rejectPromise, error));
    request.end(payload);
  });
}

async function call(action, params) {
  const baseUrl = await hostBaseUrl();
  return postJson(baseUrl, { action, ...params }, await hostToken());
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
  return { ok: false, text: '设备操控失败：' + (error instanceof Error ? error.message : String(error)) };
}

function formatNodes(result, offset, limit) {
  const list = Array.isArray(result.nodes) ? result.nodes : [];
  const lines = [];
  let size = 0;
  for (let i = offset; i < Math.min(list.length, offset + limit); i++) {
    const node = list[i];
    const row = `${i + 1}. ${JSON.stringify(String(node.text || node.label || '(无文本)').slice(0, 240))}`
      + ` type=${JSON.stringify(String(node.type || '').slice(0, 120))} id=${JSON.stringify(String(node.id || '').slice(0, 120))}`
      + ` label=${JSON.stringify(String(node.label || '').slice(0, 240))}${node.clickable ? ' [可点击]' : ''} @ ${node.bounds || '无坐标'}`;
    if (size + row.length > MAX_TEXT - 500) break;
    lines.push(row);
    size += row.length + 1;
  }
  const next = offset + lines.length;
  const focus = [result.bundle ? `应用=${result.bundle}` : '', result.page ? `页面=${result.page}` : ''].filter((s) => s.length > 0).join(' ');
  return `${focus ? focus + '\n' : ''}界面节点 ${list.length} 个；snapshotId=${result.snapshotId || ''} capturedAt=${result.capturedAt || 0}\n`
    + lines.join('\n') + (next < list.length ? `\n后续节点：使用相同 snapshotId，offset=${next} 继续；界面变化后重新观察。` : '\n已列完。');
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
  if (!handheld && !desktopFallback) {
    return;
  }

  ctx.tools.register(defineTool({
    name: 'device_observe',
    description: '重新抓取当前设备界面，返回节点文本、类型、无障碍标签、坐标和快照编号。大界面用返回的 snapshotId 与 offset 翻页，快照有效期30秒；操作或界面变化后重新观察。坐标使用设备物理像素。',
    parameters: {
      snapshotId: { type: 'string', description: '仅翻页时填上一次返回的快照编号；省略则重新抓取界面' },
      offset: { type: 'integer', description: '从第几个节点开始，默认0' },
      limit: { type: 'integer', description: '本页节点上限，默认60，最大100' },
    },
    output,
    async execute(args = {}) {
      try {
        const offset = Number.isSafeInteger(args.offset) && args.offset >= 0 ? args.offset : 0;
        const limit = Number.isSafeInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 100) : 60;
        const snapshotId = typeof args.snapshotId === 'string' ? args.snapshotId : '';
        if (offset > 0 && !snapshotId) return failText(new Error('翻页需要上一页的 snapshotId'));
        const result = await call('observe', { snapshotId });
        return okText(formatNodes(result, offset, limit));
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_tap',
    description: '点击当前设备界面。优先用 text 按可见文本模糊匹配并点击其中心；也可直接给物理像素坐标 x/y。自动识别无障碍“单击聚焦、双击执行”提示并改用双击；也可显式传 double_click。危险动作（删除/支付/转账/卸载/清空/退出登录）必须先向用户确认。',
    parameters: {
      text: { type: 'string', description: '目标文本（模糊匹配，优先可点击节点）' },
      x: { type: 'integer', description: '物理像素 x（与 text 二选一）' },
      y: { type: 'integer', description: '物理像素 y（与 text 二选一）' },
      double_click: { type: 'boolean', description: '是否使用双击；省略时根据界面无障碍提示自动判断' },
    },
    output,
    async execute(args) {
      try {
        const result = await call('tap', {
          text: typeof args.text === 'string' ? args.text : undefined,
          x: Number.isInteger(args.x) ? args.x : undefined,
          y: Number.isInteger(args.y) ? args.y : undefined,
          doubleClick: typeof args.double_click === 'boolean' ? args.double_click : undefined,
        });
        const hit = result.hit ? `（命中“${result.hit}” @ ${result.x},${result.y}）` : '';
        const mode = result.doubleClick === true ? '（双击）' : '';
        return okText(`已点击${mode}${hit}\n${String(result.output || '').trim()}`);
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_swipe',
    description: '在当前设备界面滑动。可用 direction（up/down/left/right），或显式起止物理像素坐标 x1/y1/x2/y2。',
    parameters: {
      direction: { type: 'string', enum: ['up', 'down', 'left', 'right'], description: '滑动方向' },
      x1: { type: 'integer', description: '起点 x（显式坐标时必填）' },
      y1: { type: 'integer', description: '起点 y（显式坐标时必填）' },
      x2: { type: 'integer', description: '终点 x（显式坐标时必填）' },
      y2: { type: 'integer', description: '终点 y（显式坐标时必填）' },
    },
    output,
    async execute(args) {
      try {
        const result = await call('swipe', {
          direction: typeof args.direction === 'string' ? args.direction : undefined,
          x1: Number.isInteger(args.x1) ? args.x1 : undefined,
          y1: Number.isInteger(args.y1) ? args.y1 : undefined,
          x2: Number.isInteger(args.x2) ? args.x2 : undefined,
          y2: Number.isInteger(args.y2) ? args.y2 : undefined,
        });
        return okText('已滑动\n' + String(result.output || '').trim());
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_key',
    description: '在当前设备界面发送系统按键：Back（返回）、Home（回桌面）、Power（电源键）。',
    parameters: {
      name: { type: 'string', required: true, enum: ['Back', 'Home', 'Power'], description: '按键名' },
    },
    output,
    async execute(args) {
      try {
        const result = await call('key', { name: args.name });
        return okText(`已发送按键 ${args.name}\n${String(result.output || '').trim()}`);
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_input',
    description: '向当前获得焦点的输入框输入文本（先 device_tap 聚焦输入框）。不支持引号、分号、竖线、美元符号等组合字符。',
    parameters: {
      text: { type: 'string', required: true, description: '要输入的文本' },
    },
    output,
    async execute(args) {
      try {
        const result = await call('input', { text: args.text });
        return okText(`已输入文本\n${String(result.output || '').trim()}`);
      } catch (error) { return failText(error); }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'device_launch',
    description: '在当前设备上拉起一个应用：bundle 为包名；ability 可选，省略时先试隐式入口，失败会自动回退尝试 EntryAbility / MainAbility。',
    parameters: {
      bundle: { type: 'string', required: true, description: '应用包名，例如 com.example.app' },
      ability: { type: 'string', description: 'Ability 名，可选' },
    },
    output,
    async execute(args) {
      try {
        const result = await call('launch', { bundle: args.bundle, ability: args.ability });
        return okText(`已尝试拉起 ${args.bundle}\n${String(result.output || '').trim()}`);
      } catch (error) { return failText(error); }
    },
  }));
}

export { apply, inject, name };
