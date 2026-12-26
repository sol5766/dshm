/**
 * DSHM 电脑控制（Computer Use）Agent 工具（仅 entry / 2in1）。
 *
 * 本插件只做薄转发：把 `computer_*` 工具调用 POST 给宿主进程内的
 * `/dshm-computer-control/tool`，由 `hostcore/app/dshm-computer-control.cjs`
 * 统一做工具语义、文件桥、权限门禁、坐标换算、策略与审计。插件不接触桥文件、
 * 不发任意 shell、不与 `device_*`（HDC 调试通道）混用。
 *
 * 注册门禁：`DSHM_DEVICE_FORM === 'desktop'`（调试可用
 * `DSHM_COMPUTER_CONTROL_TOOLS=force|off` 覆盖）。
 */
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { join } from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';

const name = 'dshm-computer-control-tools';
const inject = ['tools'];
const TOOL_PATH = '/dshm-computer-control/tool';
const REQUEST_TIMEOUT_MS = 45_000;

export function computerControlToolsEnabled(env = process.env) {
  const mode = String(env.DSHM_COMPUTER_CONTROL_TOOLS || '').trim().toLowerCase();
  if (mode === 'off') return false;
  if (mode === 'force') return true;
  const form = String(env.DSHM_DEVICE_FORM || '').trim().toLowerCase();
  /*
   * 2026-12-17：只有 2in1/PC 形态且由 entry 安装包启动才注册 computer_*。
   * 双形态平板装 tablet 包时即使当前处于 PC 模式也不注册，避免出现点不动的
   * 电脑控制按钮。单测/手动宿主可用 DSHM_COMPUTER_CONTROL_TOOLS=force 强制。
   */
  const entryModule = String(env.DSHM_ENTRY_MODULE || '').trim().toLowerCase();
  const pcMode = String(env.DSHM_PC_MODE || '').trim() === '1';
  /* DSHM 端侧补丁 2026-12-20：双形态平板 PC 模式也允许 entry 包注册 CUA 工具。 */
  return (form === 'desktop' || pcMode) && entryModule === 'entry';
}

async function hostBaseUrl() {
  const home = String(process.env.DSHM_HOME ?? '').trim();
  if (home.length === 0) throw new Error('电脑控制不可用：DSHM_HOME 未设置');
  let info;
  try {
    info = JSON.parse(await readFile(join(home, 'host-ready.json'), 'utf8'));
  } catch (error) {
    throw new Error(`电脑控制不可用：读不到 host-ready.json（${error instanceof Error ? error.message : String(error)}）`);
  }
  const baseUrl = typeof info.baseUrl === 'string' ? info.baseUrl : '';
  if (baseUrl.length === 0) throw new Error('电脑控制不可用：host-ready.json 里没有 baseUrl');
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

function postJson(baseUrl, body, token) {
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
      finish(rejectPromise, new Error('电脑控制请求超时（宿主无响应）'));
      try { if (request !== null) request.destroy(); } catch { /* ignore */ }
    }, REQUEST_TIMEOUT_MS);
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
        let parsed = null;
        try { parsed = JSON.parse(text); } catch { parsed = null; }
        if (parsed === null) {
          finish(rejectPromise, new Error(`HTTP ${response.statusCode} 响应不是 JSON`));
          return;
        }
        finish(resolvePromise, { status: response.statusCode, body: parsed });
      });
    });
    request.on('error', (error) => finish(rejectPromise, error));
    request.end(payload);
  });
}

function textOf(value) {
  return typeof value === 'string' ? value : JSON.stringify(value ?? null);
}

async function callTool(toolName, args) {
  const baseUrl = await hostBaseUrl();
  const { status, body } = await postJson(baseUrl, { tool: toolName, args: args ?? {} }, await hostToken());
  if (status < 200 || status >= 300 || !body || typeof body !== 'object') {
    throw new Error(`电脑控制请求失败：HTTP ${status}`);
  }
  if (body.ok === true) {
    return { ok: true, text: textOf(body.data) };
  }
  const code = typeof body.code === 'string' && body.code.length > 0 ? body.code : 'internal';
  const message = typeof body.message === 'string' && body.message.length > 0
    ? body.message
    : '电脑控制执行失败（宿主未给出原因）';
  return {
    ok: false,
    text: JSON.stringify({
      ok: false,
      code,
      message,
      ...(typeof body.action_sent === 'boolean' ? { action_sent: body.action_sent } : {}),
      ...(typeof body.command_id === 'string' && body.command_id.length > 0 ? { command_id: body.command_id } : {}),
    }),
  };
}

function okText(text) {
  return { ok: true, text };
}
function failText(error) {
  return {
    ok: false,
    text: JSON.stringify({
      ok: false,
      code: 'internal',
      message: `电脑控制失败：${error instanceof Error ? error.message : String(error)}`,
      action_sent: false,
    }),
  };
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
  // dsh-tools 把 (args, value) 两个参数都传给 render；这里只用 value。
  render: (_args, value) => [{ type: 'text', text: value.text }],
};

function apply(ctx) {
  if (!computerControlToolsEnabled()) {
    console.log(`[${name}] 不注册电脑控制工具：当前形态=${String(process.env.DSHM_DEVICE_FORM || 'unknown')}（仅 PC / 2in1）`);
    return;
  }
  /* 诊断：让宿主 /dshm-computer-control/status 能回报本轮是否真的注册了 computer_*。 */
  globalThis.__DSHM_CUA_TOOLS__ = {
    form: String(process.env.DSHM_DEVICE_FORM || ''),
    count: 0,
    at: Date.now(),
  };
  const add = (toolName, description, parameters) => {
    ctx.tools.register(defineTool({
      name: toolName,
      description,
      parameters: parameters ?? {},
      output,
      async execute(args = {}) {
        try {
          return await callTool(toolName, args);
        } catch (error) {
          return failText(error);
        }
      },
    }));
  };
  const TARGET = {
    type: 'object',
    description: '坐标目标 {x,y}，取自最近一次截图（image 坐标，0<=x<width, 0<=y<height）；不支持无障碍元素目标',
    additionalProperties: false,
    properties: {
      x: { type: 'number', required: true, description: '截图 image 横坐标（0<=x<width）' },
      y: { type: 'number', required: true, description: '截图 image 纵坐标（0<=y<height）' },
    },
  };
  const APP_REF = {
    description: '应用引用 {bundle_id} 或 {name}；裸字符串按 bundle_id 解释。可用 computer_list_apps 查看已知候选',
    oneOf: [
      { type: 'string', description: '按 bundle_id 解释的应用标识' },
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          bundle_id: { type: 'string', description: '应用 bundle_id' },
          name: { type: 'string', description: '应用显示名别名' },
        },
      },
    ],
  };

  add('computer_request_access',
    '读取电脑控制的当前状态：两项系统权限（辅助操作/截屏）、桥是否就绪、是否启用、是否支持图像输入。不主动申请权限，不弹授权框。',
    {});
  add('computer_stop',
    '结束本机电脑控制会话：重置输入状态并停止独立执行进程；任务完成或用户叫停后必须调用。下次调用其它电脑控制工具时会按需重新拉起。',
    { reason: { type: 'string', description: '可选的停止原因' } });
  add('computer_list_apps',
    '列出已知可拉起的本机应用候选（不是完整安装列表；公开 SDK 无枚举能力）。需要精确目标时传 bundle_id 或用 computer_get_state 的 app_ref。',
    {});
  add('computer_list_windows',
    '列出当前窗口矩形与最大非自身窗口（诊断参考）。窗口信息没有身份/标题；坐标仍按整屏截图处理，不要减窗口偏移。',
    {});
  add('computer_get_state',
    '观察当前真实屏（display 0）：可拉起 app_ref 指定的应用，返回窗口矩形、可视模式说明与截图元数据。include_screenshot=true 时截图落沙箱并返回 screenshot_path、shot_seq、captured_at，用 read_image 读取图片；动作可传 shot_seq 绑定这张截图；本平台无无障碍树。',
    {
      app_ref: APP_REF,
      include_screenshot: { type: 'boolean', description: '是否截屏并返回 screenshot_path / capture 元数据' },
    });
  add('computer_find_text',
    '用系统 OCR 在当前屏幕上按可见文字定位按钮/标签，返回 matches[].target（可直接作为 computer_click 的 target，image 坐标）。找不到返回 matches=[]，绝不编造坐标。',
    {
      query: { type: 'string', required: true, description: '要找的可见文字（1-200 字符，如「保存更改」）' },
      min_score: { type: 'number', description: '最低匹配分 0-1，默认 0.72' },
      max_results: { type: 'integer', description: '最多返回条数 1-20，默认 5' },
    });
  add('computer_zoom',
    '在最新整屏截图上截取一块小区域并放大（长边最多 1600），用于看清小字、小图标或密集控件。返回 screenshot_path（用 read_image 查看）、crop（整屏 image 坐标）与 scale；点击前按 source_x = crop.x + zoom_x / scale、source_y = crop.y + zoom_y / scale 换算回整屏截图坐标。',
    {
      x: { type: 'number', required: true, description: '裁剪区域左上角 x（最新整屏截图 image 坐标）' },
      y: { type: 'number', required: true, description: '裁剪区域左上角 y（最新整屏截图 image 坐标）' },
      width: { type: 'number', required: true, description: '裁剪区域宽度（image 像素）' },
      height: { type: 'number', required: true, description: '裁剪区域高度（image 像素）' },
      zoom: { type: 'number', description: '放大倍数 1-4，默认 2；输出长边最多 1600' },
    });
  add('computer_wait',
    '事件驱动等待：等当前屏幕出现真实变化并稳定（最长 10000ms），适合加载、弹窗、启动后等待；返回 changed/stable/timed_out/polls/wait_ms。若 unchanged 不要盲目重复等待或重复点击，先重新截图确认。',
    {
      timeout_ms: { type: 'integer', description: '最长等待毫秒 300-10000，默认 3000' },
    });
  const RECT = {
    type: 'object',
    additionalProperties: false,
    properties: {
      x: { type: 'number', required: true, description: '截图 image 坐标 x' },
      y: { type: 'number', required: true, description: '截图 image 坐标 y' },
      width: { type: 'number', required: true, description: '控件宽度' },
      height: { type: 'number', required: true, description: '控件高度' },
    },
  };
  add('computer_memory',
    '已验证控件记忆（只存语义标签与相对几何，不保存输入内容）：remember（必须 verified:true 且先有截图）、recall（返回相对当前截图的 target）、list、forget。屏幕比例变化超过 15% 时拒绝复用旧坐标。',
    {
      op: { type: 'string', enum: ['remember', 'recall', 'list', 'forget'], description: '操作类型' },
      label: { type: 'string', description: '语义控件标签，如「保存按钮」' },
      rect: RECT,
      app_ref: APP_REF,
      verified: { type: 'boolean', description: 'remember 时必须为 true（确认已看到实际效果）' },
    });
  const FRESHNESS_OPTIONS = {
    shot_seq: { type: 'integer', description: '动作所依据的截图序号（computer_get_state / computer_find_text / computer_zoom 返回的 shot_seq）；不传则按最新截图鲜度校验' },
    max_age_ms: { type: 'integer', description: '允许的截图最大年龄毫秒（500-120000，默认 15000）；超时返回 stale_frame，先重新截图' },
    command_id: { type: 'string', description: '可选幂等命令 ID（1-128 字符）；相同 ID 在 TTL 内返回上次结果/失败，不重复执行' },
  };
  const VERIFY_OPTIONS = {
    verify_change: { type: 'boolean', description: '设为 true 时等待画面真实变化并返回 verification(changed/stable/timeout) 回执；默认 false' },
    verify_timeout_ms: { type: 'integer', description: 'verify_change 最长等待毫秒，300-10000，默认 2000' },
    digest_ignore: {
      type: 'object',
      additionalProperties: false,
      description: '可选：画面校验摘要忽略的边缘比例（0-0.4）；默认已忽略顶部状态栏/时钟与底部提示条，通常不用传',
      properties: {
        top: { type: 'number', description: '顶部忽略比例，默认 0.015' },
        bottom: { type: 'number', description: '底部忽略比例，默认 0.005' },
        left: { type: 'number', description: '左侧忽略比例，默认 0' },
        right: { type: 'number', description: '右侧忽略比例，默认 0' },
      },
    },
  };
  add('computer_click',
    '按最近一次截图的 image 坐标点击/双击/右键。鼠标按钮 left|right|middle，click_count 1-3，可用 modifiers（如 Ctrl+Shift）。危险动作（删除/支付/发送/授权）请先向用户确认。关键操作建议传 verify_change:true。',
    {
      target: TARGET,
      mouse_button: { type: 'string', enum: ['left', 'right', 'middle'], description: '鼠标按钮，默认 left' },
      click_count: { type: 'integer', description: '点击次数 1-3，默认 1' },
      modifiers: { type: 'string', description: '修饰键和弦，如 Ctrl+Shift' },
      strategy: { type: 'string', enum: ['auto', 'a11y', 'event'], description: 'a11y 在本平台不可用；默认 auto' },
      ...FRESHNESS_OPTIONS,
      ...VERIFY_OPTIONS,
    });
  add('computer_drag',
    '按最近一次截图的 image 坐标从 from_target 拖拽到 to，可带修饰键；常用于移动文件/选中文本。关键操作建议传 verify_change:true。',
    {
      from_target: TARGET,
      to: TARGET,
      modifiers: { type: 'string', description: '修饰键和弦，如 Shift' },
      ...FRESHNESS_OPTIONS,
      ...VERIFY_OPTIONS,
    });
  add('computer_scroll',
    '在指定截图坐标处滚动。scroll_direction=up|down|left|right，scroll_amount 为页数（1 页约 3 格）。关键滚动建议传 verify_change:true。',
    {
      target: TARGET,
      scroll_direction: { type: 'string', enum: ['up', 'down', 'left', 'right'], description: '滚动方向' },
      scroll_amount: { type: 'number', description: '页数，默认 1' },
      ...FRESHNESS_OPTIONS,
      ...VERIFY_OPTIONS,
    });
  add('computer_type',
    '向当前焦点输入文本。默认走剪贴板粘贴（会覆盖用户剪贴板，需提示）；strategy=event 才逐字符发键且仅支持 ASCII。可传 verify_change:true 等待输入后的画面变化回执。',
    {
      text: { type: 'string', required: true, description: '要输入的文本（1-5000 字符）' },
      target: TARGET,
      strategy: { type: 'string', enum: ['paste', 'event'], description: '输入策略，默认 paste' },
      ...FRESHNESS_OPTIONS,
      ...VERIFY_OPTIONS,
    });
  add('computer_paste',
    '把文本写入剪贴板并发送到当前焦点（优先系统 PASTE 键，失败回退 Ctrl+V）。会覆盖用户剪贴板；可传 verify_change:true 确认画面变化。',
    {
      text: { type: 'string', required: true, description: '要粘贴的文本（1-5000 字符）' },
      ...FRESHNESS_OPTIONS,
      ...VERIFY_OPTIONS,
    });
  add('computer_key',
    '发送键盘按键或和弦，如 Ctrl+A、Alt+F4、Return。可 repeat（1-100）与 hold_seconds（0-10）长按。可传 verify_change:true 确认画面变化。',
    {
      text: { type: 'string', required: true, description: '按键/和弦，如 Ctrl+A' },
      repeat: { type: 'integer', description: '重复次数，默认 1' },
      hold_seconds: { type: 'number', description: '按住时长秒，默认 0' },
      ...FRESHNESS_OPTIONS,
      ...VERIFY_OPTIONS,
    });
  add('computer_perform_action',
    '本平台不可用：没有无障碍树，语义动作（按元素索引执行）无法完成；改用 computer_click 坐标点击。',
    { target: TARGET, action: { type: 'string', description: '语义动作名（本平台不支持）' } });
  add('computer_set_value',
    '本平台不可用：没有无障碍元素可设置；改用 computer_click 聚焦 + computer_paste/computer_type。',
    { target: TARGET, value: { type: 'string', description: '目标值（本平台不支持直接设置）' } });
  add('computer_select_text',
    '本平台不可用：没有无障碍语义可选文本；改用 computer_drag 或 computer_key 选择。',
    { target: TARGET, text_range: { type: 'string', description: '文本范围（本平台不支持）' } });
  add('computer_record_start',
    '以 1-5fps 连续截屏记录当前屏幕变化（不是系统视频录制），帧保存为沙箱 JPEG，后续用 read_image 读取。',
    {
      fps: { type: 'integer', description: '帧率 1-5，默认 2' },
      maxFrames: { type: 'integer', description: '最多帧数 1-300，默认 300' },
    });
  add('computer_record_stop',
    '停止当前截屏帧流录制，返回会话 id、目录、帧数、字节数与时长。',
    {});
  const ACTION_STEP = {
    type: 'object',
    additionalProperties: false,
    description: '一个原子动作；kind 决定其余字段',
    properties: {
      kind: { type: 'string', enum: ['click', 'drag', 'scroll', 'type', 'paste', 'key', 'wait'], required: true, description: '动作类型' },
      target: TARGET,
      to: TARGET,
      from_target: TARGET,
      text: { type: 'string', description: 'type/paste/key 的文本或按键和弦' },
      mouse_button: { type: 'string', enum: ['left', 'right', 'middle'], description: '鼠标按钮' },
      click_count: { type: 'integer', description: '点击次数 1-3' },
      modifiers: { type: 'string', description: '修饰键和弦，如 Ctrl+Shift' },
      scroll_direction: { type: 'string', enum: ['up', 'down', 'left', 'right'], description: '滚动方向' },
      scroll_amount: { type: 'number', description: '滚动页数' },
      timeout_ms: { type: 'integer', description: 'wait 的最长等待毫秒' },
      stop_if_changed: { type: 'boolean', description: '该步验证到 changed:true 后停止后续动作' },
      ...VERIFY_OPTIONS,
    },
  };
  add('computer_actions',
    '一次提交 1-4 个顺序原子动作（click/drag/scroll/type/paste/key/wait），适合连续填表、切页、导航。每步仍走同一门禁与坐标校验，任一步失败立即截断并返回步号；某步 changed:false 时默认停止后续派发。reduce 轮次但不越过验证。',
    {
      actions: { type: 'array', items: ACTION_STEP, description: '顺序执行的原子动作列表（1-4 步，宿主执行时校验）' },
      stop_on_no_change: { type: 'boolean', description: '某步 changed:false 时停止后续动作，默认 true' },
      ...FRESHNESS_OPTIONS,
    });
  add('computer_journal',
    '读取最近的操作日志（只读）：返回每步工具名/结果/耗时/目标 bundle，不含输入文本或截图内容；用于回答"刚才做了什么"或失败复盘，不能重放输入。',
    { limit: { type: 'integer', description: '返回最近条数 1-50，默认 20' } });
  globalThis.__DSHM_CUA_TOOLS__.count = 22;
}

export { apply, name, inject };
