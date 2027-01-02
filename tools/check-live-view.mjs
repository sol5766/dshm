#!/usr/bin/env node
/**
 * 门禁：实况窗（issue #32）已获 AGC 实况窗权益（2026-12-29）——移动端启用、PC/2in1 不接线。
 *
 * 约束：
 *   A 静态纪律：LiveView.ets 具备系统开关/权益错误码降级、sequence 递增、启动清扫、
 *     API 24/26 字段门槛、隐私复用、Phone/Tablet 形态门禁；平台导出 LiveViewService；
 *   B 形态边界：只有 tablet / phone WebApp 接线（import/startPolling/stopPolling），
 *     entry（PC/2in1）不得出现 LiveViewService / LiveViewKit / 实况窗调试面板 / 胶囊图标；
 *   C 面板与宿主：面板有实况窗开关且按形态隐藏桌面端；宿主提供 liveViewEnabled（默认关）
 *     与 runningSince（最早运行起点）；VM 真跑验证开关持久化、计时、回环 403。
 *
 * 用法：
 *   node tools/check-live-view.mjs
 *   node tools/check-live-view.mjs --self-test
 */
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire as nodeCreateRequire } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_TEST = process.argv.includes('--self-test');
const rel = (p) => join(ROOT, p);
const read = (p) => existsSync(rel(p)) ? readFileSync(rel(p), 'utf8') : '';
const require0 = nodeCreateRequire(import.meta.url);

const NODE_ASSETS = [
  "dshm_live_node_task_blue.png", "dshm_live_node_task_gray.png",
  "dshm_live_node_run_blue.png", "dshm_live_node_run_gray.png",
  "dshm_live_node_done_blue.png", "dshm_live_node_done_gray.png",
  "dshm_live_whale_run_0.png", "dshm_live_whale_run_1.png",
  "dshm_live_whale_run_2.png", "dshm_live_whale_run_3.png",
  "dshm_live_whale_wait.png",
  "dshm_live_ill_whale_run.png", "dshm_live_ill_whale_auth.png",
  "dshm_live_ill_whale_done.png", "dshm_live_ill_whale_fail.png",
];

function loadWorld() {
  return {
    lv: read('platform/src/main/ets/system/LiveView.ets'),
    design: read('platform/src/main/ets/system/LiveViewDesign.ets'),
    fb: read('platform/src/main/ets/system/FloatingBall.ets'),
    index: read('platform/src/main/ets/Index.ets'),
    webapp: {
      entry: read('entry/src/main/ets/pages/WebApp.ets'),
      tablet: read('tablet/src/main/ets/pages/WebApp.ets'),
      phone: read('phone/src/main/ets/pages/WebApp.ets'),
    },
    host: read('hostcore/app/dshm-floating.cjs'),
    panel: read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js'),
    icons: {
      phone: existsSync(rel('phone/src/main/resources/rawfile/dshm_live_capsule.png'))
        ? readFileSync(rel('phone/src/main/resources/rawfile/dshm_live_capsule.png')) : null,
      tablet: existsSync(rel('tablet/src/main/resources/rawfile/dshm_live_capsule.png'))
        ? readFileSync(rel('tablet/src/main/resources/rawfile/dshm_live_capsule.png')) : null,
      entry: existsSync(rel('entry/src/main/resources/rawfile/dshm_live_capsule.png')),
      nodes: {
        phone: NODE_ASSETS
          .map((name) => existsSync(rel('phone/src/main/resources/rawfile/' + name))
            ? readFileSync(rel('phone/src/main/resources/rawfile/' + name)) : null),
        tablet: NODE_ASSETS
          .map((name) => existsSync(rel('tablet/src/main/resources/rawfile/' + name))
            ? readFileSync(rel('tablet/src/main/resources/rawfile/' + name)) : null),
        entry: NODE_ASSETS
          .some((name) => existsSync(rel('entry/src/main/resources/rawfile/' + name))),
      },
    },
  };
}

function staticChecks(w) {
  const bad = [];
  const need = (cond, msg) => { if (!cond) bad.push(msg); };
  need(w.lv.length > 0, 'LiveView.ets 缺失');
  need(/isLiveViewEnabled\(\)/.test(w.lv), 'LiveView.ets 缺 isLiveViewEnabled 门禁');
  need(w.lv.includes('1003500004') && w.lv.includes('1003500005'), 'LiveView.ets 缺权益/开关错误码降级');
  need(/degraded\s*=\s*true/.test(w.lv), 'LiveView.ets 缺永久降级标记');
  need(/seq\s*=\s*LiveViewService\.seq\s*\+\s*1/.test(w.lv), 'LiveView.ets 缺 sequence 递增');
  need(w.lv.includes('getActiveLiveView') && /sweepStale/.test(w.lv), 'LiveView.ets 缺启动清扫');
  need(w.lv.includes('AUTO_STOP_WHEN_APP_TERMINATE') && w.design.includes('aliveTime'), 'LiveView 设计缺生命周期兜底');
  need(w.lv.includes('notificationManager.cancel'), 'LiveView.ets 缺通知撤销');
  need(/status\.privacy/.test(w.lv), 'LiveView.ets 未复用 privacy（锁屏会显示会话标题）');
  need(w.lv.includes('ERR_ALREADY') && w.lv.includes('1003500006'), 'LiveView.ets 缺“卡片已存在”处理');
  need(/deviceInfo\.deviceType/.test(w.lv), 'LiveView.ets 缺 Phone/Tablet 形态门禁');
  need(/import\s*\{[^}]*LiveViewDesign[^}]*\}\s*from\s*'\.\/LiveViewDesign'/.test(w.lv),
    'LiveView.ets 必须复用 LiveViewDesign');
  need(w.lv.includes('LiveViewDesign.build'), 'LiveView.ets 未通过 LiveViewDesign.build 构建卡片');
  need(w.lv.includes('activeSessionId') || w.lv.includes('todoTotal'), 'LiveView.ets 未消费富任务字段');
  const lvCode = w.lv.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  need(!lvCode.includes('/dshm-floating/api/'), 'LiveView.ets 不得持有宿主端点字面量（经 fetchFloatingStatus 复用）');
  need(w.fb.includes('/dshm-floating/api/status') && /export async function fetchFloatingStatus/.test(w.fb),
    'FloatingBall.ets 必须导出 fetchFloatingStatus 且持有端点字面量');
  need(w.fb.includes('liveViewEnabled?: boolean') && w.fb.includes('runningSince?: number'),
    'FloatingStatus 缺 liveViewEnabled / runningSince');
  for (const field of ['activeSessionId', 'taskStartedAt', 'toolName', 'todoTitle', 'todoDone', 'todoTotal',
    'approvalPending', 'approvalTool', 'progress', 'durationMs']) {
    need(w.fb.includes(field + '?:'), 'FloatingStatus 缺富任务字段 ' + field);
  }
  need(/import\s*\{[^}]*fetchFloatingStatus[^}]*\}\s*from\s*'\.\/FloatingBall'/.test(w.lv),
    'LiveView.ets 必须从 FloatingBall 导入 fetchFloatingStatus');
  need(/export\s*\{[^}]*LiveViewService[^}]*\}\s*from\s*'\.\/system\/LiveView'/.test(w.index),
    'platform Index.ets 必须导出 LiveViewService');
  need(!w.index.includes('LiveViewDebug'), 'platform Index.ets 不得导出实况窗调试面板');
  need(!existsSync(rel('platform/src/main/ets/notify/LiveViewDebug.ets'))
    && !existsSync(rel('platform/src/main/ets/view/LiveViewDebugPanel.ets')),
    '实况窗调试面板代码应已移除');
  for (const shell of ['tablet', 'phone']) {
    const src = w.webapp[shell];
    need(/import\s*\{[^}]*LiveViewService[^}]*\}\s*from\s*'platform'/.test(src), shell + ' WebApp 缺 LiveViewService import');
    need(!src.includes('LiveViewDebug'), shell + ' 不得残留实况窗调试面板');
    const startAt = src.indexOf('private startFloatingBallService');
    need(startAt >= 0 && src.slice(startAt, startAt + 900).includes('LiveViewService.startPolling(ctx, this.launchUrl)'),
      shell + ' startFloatingBallService 缺 LiveViewService.startPolling');
    need(src.includes('LiveViewService.stopPolling()'), shell + ' 缺 LiveViewService.stopPolling');
  }
  /* PC / 2in1 不支持实况窗：入口壳不得 import/启动/挂载任何实况窗能力。 */
  for (const token of ['LiveViewService', 'LiveViewKit', 'LiveViewDebug', 'dshm_live_capsule', 'dshm_live_node_']) {
    need(!w.webapp.entry.includes(token), 'entry/PC WebApp 不得接线实况窗：' + token);
  }
  need(w.icons.entry === false, 'entry 不应保留活动实况窗胶囊图标');
  need(w.icons.nodes.entry === false, 'entry 不应包含实况窗节点/插画资源');
  need(w.icons.tablet !== null && w.icons.phone !== null, 'phone/tablet 缺少实况窗胶囊图标');
  need(w.icons.tablet !== null && w.icons.phone !== null && w.icons.tablet.equals(w.icons.phone),
    'phone/tablet 胶囊图标不一致');
  for (let i = 0; i < NODE_ASSETS.length; i++) {
    const a = w.icons.nodes.phone[i];
    const b = w.icons.nodes.tablet[i];
    need(a !== null && b !== null, 'phone/tablet 缺少实况窗节点/插画资源 ' + NODE_ASSETS[i]);
    need(a !== null && b !== null && a.equals(b), 'phone/tablet 实况窗节点/插画资源不一致 ' + NODE_ASSETS[i]);
  }
  /* 统一视觉设计：鸿蒙进度模板 + 真实任务数据 + API 24/26 字段 + 隐私/深色安全配色。 */
  need(w.design.length > 0, 'LiveViewDesign.ets 缺失');
  need(/api\s*>=\s*24/.test(w.design) && /api\s*>=\s*26/.test(w.design),
    'LiveViewDesign 缺 API 24/26 字段门槛');
  need(/layoutData\s*:/.test(w.design), 'LiveViewDesign 缺 layoutData（API 26 必填，缺了报 401）');
  need(w.design.includes('LAYOUT_TYPE_PROGRESS') && /nodeIcons\s*:/.test(w.design),
    'LiveViewDesign 未使用进度模板/节点图标');
  for (const token of ['dshm_live_node_task_blue.png', 'dshm_live_node_task_gray.png',
    'dshm_live_node_run_blue.png', 'dshm_live_node_run_gray.png',
    'dshm_live_node_done_blue.png', 'dshm_live_node_done_gray.png']) {
    need(w.design.includes(token), 'LiveViewDesign 缺官方样例式节点图标 ' + token);
  }
  need(w.design.includes('CAPSULE_TYPE_TIMER') && w.design.includes('CAPSULE_TYPE_TEXT'),
    'LiveViewDesign 缺计时/文本胶囊');
  need(w.design.includes('TIMER_PLACEHOLDER'), 'LiveViewDesign 缺计时占位符');
  need(w.design.includes('EXTENSION_TYPE_ICON') && w.design.includes('dshm_live_ill_whale_run.png')
    && w.design.includes('dshm_live_ill_whale_auth.png') && w.design.includes('dshm_live_ill_whale_done.png')
    && w.design.includes('dshm_live_ill_whale_fail.png'), 'LiveViewDesign 缺鲸鱼娘辅助区插画');
  need(w.design.includes('LINE_TYPE_DOTTED_LINE') && w.design.includes('INDICATOR_TYPE_OVERLAY')
    && w.design.includes('whaleRunFrame') && w.design.includes('dshm_live_whale_run_0.png')
    && w.design.includes('dshm_live_whale_run_3.png') && w.design.includes('dshm_live_whale_wait.png'),
    'LiveViewDesign 缺鲸鱼娘进度指示/奔跑帧');
  need(/indicatorIcon\s*=\s*LiveViewDesign\.whaleRunFrame/.test(w.design)
    && /indicatorIcon\s*=\s*WHALE_WAIT/.test(w.design), 'LiveViewDesign 未把鲸鱼娘绑定到 progress 指示位置');
  need(w.lv.includes('POLL_ANIM_MS') && /animFrame\s*=\s*\(LiveViewService\.animFrame\s*\+\s*1\)\s*%\s*4/.test(w.lv)
    && w.lv.includes("'|f'"), 'LiveView.ets 缺运行态奔跑帧轮询/更新键');
  need(/frame\s*\?:\s*number/.test(w.design), 'LiveViewDesignInput 缺 frame 字段');
  need(/phase === 'waiting'/.test(w.design) && /mute\s*=\s*typeof input\.mute === 'boolean' \? input\.mute : false/.test(w.design),
    'LiveViewDesign 待授权未默认强提醒');
  need(w.design.includes('privacy') && w.design.includes('DSHM'), 'LiveViewDesign 缺隐私态兜底');
  need(w.design.includes('actionLabel') && w.design.includes('formatDuration'),
    'LiveViewDesign 缺动作映射/用时格式');
  /* 面板：移动端有开关，桌面端无此入口。 */
  need(w.panel.includes('saveLiveView') && w.panel.includes('liveViewEnabled'), '面板缺实况窗开关');
  need(!w.panel.includes('权限申请中，后续开放'), '面板仍残留权限申请中文案');
  need(w.panel.includes('showLiveView') && w.panel.includes("form === 'phone'") && w.panel.includes("form === 'tablet'"),
    '面板未按移动端形态显示实况窗开关');
  need(w.panel.includes('...(showLiveView ? [HRow({'), '面板未按 showLiveView 条件隐藏桌面端入口');
  /* 宿主：开关/计时/任务清单/工具/授权/进度/耗时。 */
  need(w.host.includes('liveViewEnabled') && w.host.includes('runningSince'), '宿主缺 liveViewEnabled/runningSince');
  need(/failed:\s*phase === 'done'/.test(w.host), '宿主 status 缺 failed（完成帧失败判定）');
  for (const token of ["'todo/write'", "'tool/call'", "'tool/result'", 'todoTitle', 'todoDone', 'todoTotal',
    'approvalPending', 'approvalTool', 'progress', 'durationMs', 'taskStartedAt']) {
    need(w.host.includes(token), '宿主缺富任务字段/事件 ' + token);
  }
  return bad;
}

async function hostBehavior(hostSource) {
  const bad = [];
  const need = (cond, msg) => { if (!cond) bad.push(msg); };
  const home = mkdtempSync(join(tmpdir(), 'dshm-liveview-gate-'));
  try {
    const routes = new Map();
    let subscriber = null;
    const ctx = {
      webServer: { register: (r) => { routes.set(r.path, r.handler); } },
      on: (name, fn) => { if (name === 'session/event') subscriber = fn; },
    };
    const sandbox = {
      require: (id) => {
        if (id === 'node:fs' || id === 'node:path') return require0(id);
        throw new Error('unexpected require ' + id);
      },
      module: { exports: {} },
      Buffer, Date, JSON, Math, String, Number, Set, Map, console,
    };
    vm.runInNewContext(hostSource, sandbox, { filename: 'dshm-floating.cjs' });
    const { registerFloatingBall } = sandbox.module.exports;
    registerFloatingBall(ctx, { home, diag: () => {} });
    need(typeof subscriber === 'function', '宿主未订阅 session/event');
    need(routes.has('/dshm-floating/api/status') && routes.has('/dshm-floating/api/settings'), '宿主路由缺失');
    const mkReq = (method, body, loopback = true) => {
      const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
      return {
        method,
        headers: loopback
          ? { host: '127.0.0.1:3120', 'content-type': 'application/json' }
          : { host: 'evil.example.com', 'content-type': 'application/json' },
        socket: { remoteAddress: loopback ? '127.0.0.1' : '10.0.0.9' },
        async *[Symbol.asyncIterator]() { for (const c of chunks) yield c; },
      };
    };
    const mkRes = () => {
      const out = { code: 0, body: '' };
      return { out, writeHead: (c) => { out.code = c; }, end: (t) => { out.body = String(t ?? ''); } };
    };
    const call = async (path, req) => {
      const res = mkRes();
      await routes.get(path)(req, res);
      return { code: res.out.code, json: JSON.parse(res.out.body || '{}') };
    };
    const emit = (session, event) => subscriber(session, event);

    let r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.code === 200 && r.json.ok === true, 'status 应 200');
    need(r.json.liveViewEnabled === false, 'liveViewEnabled 默认应为 false');
    need(r.json.runningSince === 0, '空闲时 runningSince 应为 0');
    r = await call('/dshm-floating/api/settings', mkReq('POST', { liveViewEnabled: true }));
    need(r.code === 200 && r.json.liveViewEnabled === true, 'POST liveViewEnabled:true 应生效');
    const saved = JSON.parse(readFileSync(join(home, 'floating-ball', 'settings.json'), 'utf8'));
    need(saved.liveViewEnabled === true, 'liveViewEnabled 应持久化');
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.liveViewEnabled === true, 'status 应回读 liveViewEnabled');
    const t0 = Date.now();
    emit({ id: 'A', title: '会话A' }, { type: 'turn/start', data: { turn: 1 } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.state === 'running' && r.json.runningSince >= t0, 'turn/start 后 runningSince 应起算');
    const sinceA = r.json.runningSince;
    await new Promise((res) => setTimeout(res, 5));
    emit({ id: 'B', title: '会话B' }, { type: 'turn/start', data: { turn: 1 } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.runningSince === sinceA, '多会话 runningSince 应取最早');
    /* 富任务数据：todo/write 进度、tool/call、approval/asked/decided 与完成耗时。 */
    emit({ id: 'A', title: '会话A' }, { type: 'turn/start', data: { turn: 1 } });
    emit({ id: 'A' }, { type: 'todo/write', data: { todos: [
      { content: '检查登录接口', status: 'completed' },
      { content: '修改登录逻辑', status: 'in_progress' },
      { content: '补充回归测试', status: 'pending' }
    ] } });
    emit({ id: 'A' }, { type: 'tool/call', data: { name: 'bash', callId: 'c1', arguments: '{}' } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.todoDone === 1 && r.json.todoTotal === 3, 'todo/write 应聚合完成数/总数');
    need(r.json.todoTitle === '修改登录逻辑', 'todoTitle 应取当前 in_progress 项');
    need(r.json.toolName === 'bash', 'tool/call 应记录 toolName');
    need(r.json.progress === 33, '有 todo 时 progress 应取完成占比');
    need(r.json.approvalPending === false, '无审批时 approvalPending 应为 false');
    emit({ id: 'A' }, { type: 'approval/asked', data: { id: 'ap1', toolName: 'bash', reason: '需要执行命令' } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.state === 'waiting' && r.json.waiting === 1, 'approval/asked 应进入 waiting');
    need(r.json.approvalPending === true && r.json.approvalTool === 'bash', '待授权应带 approvalTool');
    need(r.json.approvalReason === '需要执行命令', '待授权应带 approvalReason');
    need(r.json.taskStartedAt >= sinceA, 'taskStartedAt 应记录活动任务起点');
    emit({ id: 'A' }, { type: 'approval/decided', data: { id: 'ap1', outcome: 'allowed-once' } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.state === 'running' && r.json.waiting === 0 && r.json.approvalPending === false,
      'approval/decided 应退出 waiting');
    emit({ id: 'A' }, { type: 'tool/result', data: { message: { source: { callId: 'c1' } } } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.toolName === '', 'tool/result 应清掉当前工具');
    emit({ id: 'A' }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'ok' } } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.state === 'running' && r.json.running === 1, 'A 结束后 B 仍在运行，state 应仍为 running');
    emit({ id: 'B' }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'ok' } } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.runningSince === 0, '全部结束后 runningSince 应清零');
    need(r.json.state === 'done' && r.json.durationMs >= 0, 'turn/end 应输出完成帧与耗时');
    need(r.json.failed === false && r.json.progress === 100, '正常完成应 failed=false 且 progress=100');
    r = await call('/dshm-floating/api/settings', mkReq('POST', { liveViewEnabled: false }));
    need(r.code === 200 && r.json.liveViewEnabled === false, '关闭开关应生效');
    r = await call('/dshm-floating/api/status', mkReq('GET', undefined, false));
    need(r.code === 403, '非回环请求应 403');
    const routes2 = new Map();
    const ctx2 = { webServer: { register: (x) => { routes2.set(x.path, x.handler); } }, on: () => {} };
    registerFloatingBall(ctx2, { home, diag: () => {} });
    const res2 = mkRes();
    await routes2.get('/dshm-floating/api/settings')(mkReq('GET'), res2);
    need(JSON.parse(res2.out.body).liveViewEnabled === false, '重启后应恢复持久化的开关值');
  } catch (e) {
    bad.push('宿主 VM 行为异常：' + (e && e.message ? e.message : String(e)));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  return bad;
}

const world = loadWorld();
const violations = [...staticChecks(world), ...(await hostBehavior(world.host))];
if (violations.length > 0) {
  console.error('check-live-view：FAIL');
  for (const v of violations) console.error('  ✗ ' + v);
  process.exit(1);
}
console.log('check-live-view：OK（移动端启用实况窗 + PC 不接线 + 开关/计时/回环行为）');

if (SELF_TEST) {
  const mutants = [
    ['宿主删掉 liveViewEnabled POST 处理', (w) => { w.host = w.host.replace("if (typeof parsed.liveViewEnabled === 'boolean') next.liveViewEnabled = parsed.liveViewEnabled;", ''); }],
    ['宿主删掉 runningSince', (w) => { w.host = w.host.replace(/runningSince,/g, 'noSince,'); }],
    ['LiveView 删掉永久降级', (w) => { w.lv = w.lv.replace(/degraded = true/g, 'degraded = false'); }],
    ['LiveView 删掉启动清扫', (w) => { w.lv = w.lv.replace(/getActiveLiveView/g, 'getNoView'); }],
    ['LiveView 复制端点字面量', (w) => { w.lv = w.lv + "\nconst X = '/dshm-floating/api/status';"; }],
    ['phone 删掉 stopPolling', (w) => { w.webapp.phone = w.webapp.phone.replace('LiveViewService.stopPolling();', ''); }],
    ['tablet 删掉 startPolling', (w) => { w.webapp.tablet = w.webapp.tablet.replace('LiveViewService.startPolling(ctx, this.launchUrl);', ''); }],
    ['entry 重新接线 LiveView', (w) => { w.webapp.entry += "\n// LiveViewService"; }],
    ['entry 残留实况窗图标', (w) => { w.icons.entry = true; }],
    ['图标漂移', (w) => { w.icons.phone = Buffer.concat([w.icons.phone, Buffer.from([0])]); }],
    ['LiveView 去掉 privacy 复用', (w) => { w.lv = w.lv.replace(/status\.privacy/g, 'false'); }],
    ['宿主删掉 failed', (w) => { w.host = w.host.replace(/failed: phase === 'done'/g, "noFailed: phase === 'done'"); }],
    ['LiveViewDesign 删掉 layoutData', (w) => { w.design = w.design.replace(/layoutData\s*:/g, 'noLayout:'); }],
    ['LiveViewDesign 删掉 nodeIcons', (w) => { w.design = w.design.replace(/nodeIcons\s*:/g, 'noNodeIcons:'); }],
    ['LiveViewDesign 删掉计时占位符', (w) => { w.design = w.design.replaceAll('TIMER_PLACEHOLDER', 'noTimer'); }],
    ['LiveViewDesign 待授权改静音', (w) => { w.design = w.design.replace("? input.mute : false", '? input.mute : true'); }],
    ['宿主删掉 todo/write 聚合', (w) => { w.host = w.host.replace('state.todos.set(session.id, list);', ''); }],
    ['宿主待授权丢 toolName', (w) => { w.host = w.host.replace("toolName: typeof data.toolName === 'string' ? data.toolName : '',", ''); }],
    ['节点图标漂移', (w) => { w.icons.nodes.phone[0] = Buffer.concat([w.icons.nodes.phone[0], Buffer.from([0])]); }],
    ['鲸鱼娘奔跑帧漂移', (w) => { w.icons.nodes.phone[6] = Buffer.concat([w.icons.nodes.phone[6], Buffer.from([0])]); }],
    ['设计层删掉鲸鱼娘指示', (w) => { w.design = w.design.replace(/indicatorIcon = LiveViewDesign\.whaleRunFrame\(input\.frame\);/, "indicatorIcon = '';"); }],
    ['服务层删掉运行帧轮询', (w) => { w.lv = w.lv.replace("'|f' + String(input.frame ?? 0)", "''"); }],
    ['面板去掉 showLiveView 形态门禁', (w) => { w.panel = w.panel.replaceAll('showLiveView', 'alwaysShow'); }],
    ['面板恢复权限申请中文案', (w) => { w.panel = w.panel.replace('任务执行时在状态栏', '权限申请中，后续开放任务执行时在状态栏'); }],
    ['平台重新导出调试面板', (w) => { w.index += "\nexport { LiveViewDebugPanel } from './view/LiveViewDebugPanel';"; }],
  ];
  let failed = 0;
  for (const [name, mutate] of mutants) {
    const w = loadWorld();
    mutate(w);
    const v = [...staticChecks(w), ...(await hostBehavior(w.host))];
    if (v.length === 0) { console.error('  ✗ 变异体未被判红：' + name); failed++; }
    else console.log('  ✓ 变异体判红：' + name + '（' + v[0].slice(0, 70) + '）');
  }
  if (failed > 0) { console.error('check-live-view --self-test：FAIL（' + failed + ' 个变异体漏检）'); process.exit(1); }
  console.log('check-live-view --self-test：OK（' + mutants.length + ' 个变异体全判红）');
}
