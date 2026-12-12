#!/usr/bin/env node
/**
 * 门禁：实况窗特性（issue #32）的接线一致性与降级纪律。
 *
 * ---------------------------------------------------------------------------
 * 为什么要有这条
 * ---------------------------------------------------------------------------
 * 实况窗是「不破坏上游」的特性：数据全部来自宿主自有的 /dshm-floating/api/status，
 * 壳层 LiveViewService 在未获 AGC 权益 / 系统开关关闭时必须**静默无操作**。
 * 这类纪律违反了不会有即时症状——权益没批的机器上只是「不显示」，没人能区分
 * 「正常降级」和「接线断了」。本门禁把三件事变成显式判据：
 *
 *   A **静态纪律**：LiveView.ets 必须持有 isLiveViewEnabled 门禁、
 *     1003500004/1003500005 永久降级、sequence 递增、启动清扫、
 *     AUTO_STOP_WHEN_APP_TERMINATE + aliveTime 兜底、通知撤销；
 *     端点字面量只允许在 FloatingBall.ets（LiveView 经 fetchFloatingStatus 复用）。
 *   B **三壳接线**：entry/tablet/phone 的 WebApp.ets 都 import LiveViewService、
 *     在 startFloatingBallService 里 startPolling、在 aboutToDisappear 里 stopPolling；
 *     entry/tablet 逐字节一致；三壳 rawfile 胶囊图标逐字节一致。
 *   C **宿主行为（VM 真跑）**：liveViewEnabled 开关往返 + 持久化、
 *     runningSince 随 turn/start·turn/end 正确起算/清除、回环门禁仍然 403。
 *
 * 用法：
 *   node tools/check-live-view.mjs
 *   node tools/check-live-view.mjs --self-test   # 变异体自检（10 个，每个必须判红）
 */
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_TEST = process.argv.includes('--self-test');

const rel = (p) => join(ROOT, p);
const read = (p) => readFileSync(rel(p), 'utf8');

function loadWorld() {
  return {
    lv: read('platform/src/main/ets/system/LiveView.ets'),
    fb: read('platform/src/main/ets/system/FloatingBall.ets'),
    index: read('platform/src/main/ets/Index.ets'),
    webapp: {
      entry: read('entry/src/main/ets/pages/WebApp.ets'),
      tablet: read('tablet/src/main/ets/pages/WebApp.ets'),
      phone: read('phone/src/main/ets/pages/WebApp.ets'),
    },
    host: read('hostcore/app/dshm-floating.cjs'),
    panel: read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js'),
    icons: ['entry', 'tablet', 'phone'].map((s) =>
      readFileSync(rel(s + '/src/main/resources/rawfile/dshm_live_capsule.png'))),
  };
}

/** A + B：静态判据。返回违规列表（空 = 通过）。 */
function staticChecks(w) {
  const bad = [];
  const need = (cond, msg) => { if (!cond) bad.push(msg); };
  // A1 降级纪律标记
  need(/isLiveViewEnabled\(\)/.test(w.lv), 'LiveView.ets 缺 isLiveViewEnabled 门禁');
  need(w.lv.includes('1003500004') && w.lv.includes('1003500005'), 'LiveView.ets 缺权益/开关错误码降级');
  need(/degraded\s*=\s*true/.test(w.lv), 'LiveView.ets 缺永久降级标记');
  need(/seq\s*=\s*LiveViewService\.seq\s*\+\s*1/.test(w.lv), 'LiveView.ets 缺 sequence 递增');
  need(w.lv.includes('getActiveLiveView') && /sweepStale/.test(w.lv), 'LiveView.ets 缺启动清扫');
  need(w.lv.includes('AUTO_STOP_WHEN_APP_TERMINATE') && /aliveTime/.test(w.lv), 'LiveView.ets 缺生命周期兜底');
  need(w.lv.includes('notificationManager.cancel'), 'LiveView.ets 缺通知撤销');
  // 2026-12-11 复核补充：锁屏隐私、重复创建、形态门禁、API 版本门槛
  need(/status\.privacy/.test(w.lv), 'LiveView.ets 未复用 privacy（锁屏会显示会话标题）');
  need(w.lv.includes('ERR_ALREADY') && w.lv.includes('1003500006'), 'LiveView.ets 缺“卡片已存在”处理');
  need(/deviceInfo\.deviceType/.test(w.lv), 'LiveView.ets 缺 Phone/Tablet 形态门禁');
  need(/api\s*>=\s*24/.test(w.lv) && /api\s*>=\s*26/.test(w.lv), 'LiveView.ets 缺 API 24/26 字段门槛');
  need(/layoutData\s*:/.test(w.lv), 'LiveView.ets 缺 layoutData（API 26 必填，缺了报 401）');
  // A2 端点字面量单源（剥注释后判：说明性注释里写端点名是必要的，arch-check 同款纪律）
  const lvCode = w.lv.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  need(!lvCode.includes('/dshm-floating/api/'), 'LiveView.ets 不得持有宿主端点字面量（经 fetchFloatingStatus 复用）');
  need(w.fb.includes('/dshm-floating/api/status') && /export async function fetchFloatingStatus/.test(w.fb),
    'FloatingBall.ets 必须导出 fetchFloatingStatus 且持有端点字面量');
  need(/import\s*\{[^}]*fetchFloatingStatus[^}]*\}\s*from\s*'\.\/FloatingBall'/.test(w.lv),
    'LiveView.ets 必须从 FloatingBall 导入 fetchFloatingStatus');
  // A3 平台导出面
  need(/export\s*\{[^}]*LiveViewService[^}]*\}\s*from\s*'\.\/system\/LiveView'/.test(w.index),
    'platform Index.ets 必须导出 LiveViewService');
  // B1 三壳接线
  for (const shell of ['entry', 'tablet', 'phone']) {
    const src = w.webapp[shell];
    need(/import\s*\{[^}]*LiveViewService[^}]*\}\s*from\s*'platform'/.test(src), shell + ' WebApp 缺 LiveViewService import');
    const body = src.slice(src.indexOf('private startFloatingBallService'));
    need(body.slice(0, 600).includes('LiveViewService.startPolling(ctx, this.launchUrl)'),
      shell + ' startFloatingBallService 缺 LiveViewService.startPolling');
    need(src.includes('LiveViewService.stopPolling()'), shell + ' 缺 LiveViewService.stopPolling');
  }
  // B2 双壳逐字节 + 图标逐字节
  need(w.webapp.entry === w.webapp.tablet, 'entry/tablet WebApp.ets 不再逐字节一致');
  need(w.icons[0].equals(w.icons[1]) && w.icons[1].equals(w.icons[2]), '三壳胶囊图标不一致');
  // B3 面板与宿主开关面
  need(w.panel.includes('saveLiveView') && w.panel.includes('liveViewEnabled'), '面板缺实况窗开关');
  need(w.host.includes('liveViewEnabled') && w.host.includes('runningSince'), '宿主缺 liveViewEnabled/runningSince');
  need(/failed:\s*phase === 'done'/.test(w.host), '宿主 status 缺 failed（完成帧失败判定）');
  return bad;
}

/** C：宿主行为（VM 真跑 dshm-floating.cjs）。返回违规列表。 */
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
      // 真 fs/path（home 是临时目录，不碰用户数据）；其余 require 一律拒绝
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

    // 1) 初始：开关默认关、runningSince=0
    let r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.code === 200 && r.json.ok === true, 'status 应 200');
    need(r.json.liveViewEnabled === false, 'liveViewEnabled 默认应为 false');
    need(r.json.runningSince === 0, '空闲时 runningSince 应为 0');
    // 2) 打开开关 → 持久化 + 回读
    r = await call('/dshm-floating/api/settings', mkReq('POST', { liveViewEnabled: true }));
    need(r.code === 200 && r.json.liveViewEnabled === true, 'POST liveViewEnabled:true 应生效');
    const saved = JSON.parse(readFileSync(join(home, 'floating-ball', 'settings.json'), 'utf8'));
    need(saved.liveViewEnabled === true, 'liveViewEnabled 应持久化');
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.liveViewEnabled === true, 'status 应回读 liveViewEnabled');
    // 3) turn/start → runningSince 起算；两个会话取最早；turn/end 清除
    const t0 = Date.now();
    emit({ id: 'A', title: '会话A' }, { type: 'turn/start', data: { turn: 1 } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.state === 'running' && r.json.runningSince >= t0, 'turn/start 后 runningSince 应起算');
    const sinceA = r.json.runningSince;
    await new Promise((res) => setTimeout(res, 5)); // Date.now() 毫秒分辨率：错开起点
    emit({ id: 'B', title: '会话B' }, { type: 'turn/start', data: { turn: 1 } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.runningSince === sinceA, '多会话 runningSince 应取最早');
    emit({ id: 'A' }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'ok' } } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.runningSince > sinceA, '最早会话结束后 runningSince 应顺延');
    emit({ id: 'B' }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'ok' } } });
    r = await call('/dshm-floating/api/status', mkReq('GET'));
    need(r.json.runningSince === 0, '全部结束后 runningSince 应清零');
    // 4) 关闭开关
    r = await call('/dshm-floating/api/settings', mkReq('POST', { liveViewEnabled: false }));
    need(r.code === 200 && r.json.liveViewEnabled === false, '关闭开关应生效');
    // 5) 回环门禁
    r = await call('/dshm-floating/api/status', mkReq('GET', undefined, false));
    need(r.code === 403, '非回环请求应 403');
    // 6) 重新注册（模拟重启）→ 开关持久化恢复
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

// createRequire 供 VM 内取真 fs/path
import { createRequire as nodeCreateRequire } from 'node:module';
const require0 = nodeCreateRequire(import.meta.url);

const world = loadWorld();
const violations = [...staticChecks(world), ...(await hostBehavior(world.host))];
if (violations.length > 0) {
  console.error('check-live-view：FAIL');
  for (const v of violations) console.error('  ✗ ' + v);
  process.exit(1);
}
console.log('check-live-view：OK（静态纪律 + 三壳接线 + 宿主开关/计时往返）');

if (SELF_TEST) {
  const mutants = [
    ['宿主删掉 liveViewEnabled POST 处理', (w) => { w.host = w.host.replace("if (typeof parsed.liveViewEnabled === 'boolean') next.liveViewEnabled = parsed.liveViewEnabled;", ''); }],
    ['宿主删掉 runningSince', (w) => { w.host = w.host.replace(/runningSince,/g, 'noSince,'); }],
    ['LiveView 删掉永久降级', (w) => { w.lv = w.lv.replace(/degraded = true/g, 'degraded = false'); }],
    ['LiveView 删掉启动清扫', (w) => { w.lv = w.lv.replace(/getActiveLiveView/g, 'getNoView'); }],
    ['LiveView 复制端点字面量', (w) => { w.lv = w.lv + "\nconst X = '/dshm-floating/api/status';"; }],
    ['phone 删掉 stopPolling', (w) => { w.webapp.phone = w.webapp.phone.replace('LiveViewService.stopPolling();', ''); }],
    ['entry/tablet 漂移', (w) => { w.webapp.tablet = w.webapp.tablet + '\n// drift'; }],
    ['图标漂移', (w) => { w.icons[2] = Buffer.concat([w.icons[2], Buffer.from([0])]); }],
    ['LiveView 去掉 privacy 复用', (w) => { w.lv = w.lv.replace(/status\.privacy/g, 'false'); }],
    ['宿主删掉 failed', (w) => { w.host = w.host.replace(/failed: phase === 'done'/g, "noFailed: phase === 'done'"); }],
    ['LiveView 删掉 layoutData', (w) => { w.lv = w.lv.replace(/layoutData\s*:/g, 'noLayout:'); }],
  ];
  let failed = 0;
  for (const [name, mutate] of mutants) {
    const w = loadWorld();
    mutate(w);
    const v = [...staticChecks(w), ...(await hostBehavior(w.host))];
    if (v.length === 0) { console.error('  ✗ 变异体未被判红：' + name); failed++; }
    else console.log('  ✓ 变异体判红：' + name + '（' + v[0].slice(0, 60) + '）');
  }
  if (failed > 0) { console.error('check-live-view --self-test：FAIL（' + failed + ' 个变异体漏检）'); process.exit(1); }
  console.log('check-live-view --self-test：OK（' + mutants.length + ' 个变异体全判红）');
}
