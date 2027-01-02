#!/usr/bin/env node
/**
 * 门禁：DSHM 电脑控制（CUA）结构自洽（2026-12-16）。
 *
 * 钉住的是"接线与边界"这类会静默失效的缺陷：
 *   ① 文件桥路径/文件名与 :cua 启动链（host ↔ ArkTS ↔ EntryAbility）一致；
 *   ② op 白名单只有输入注入类原子动作，没有 shell/文件 destructive 动作；
 *   ③ computer_* 工具名在 host 与插件两侧完全一致（20 个），面板有开关/权限入口；
 *   ④ CONTROL_DEVICE 与 CUSTOM_SCREEN_CAPTURE 只进 entry（2in1）；
 *      tablet/phone 不启用电脑控制，不得声明；不申请替代型权限；
 *   ⑤ 发布 Profile 含 CONTROL_DEVICE；CUSTOM_SCREEN_CAPTURE 按 SDK 为 user_grant/normal；
 *   ⑥ 技能只在 HSP 一份，且不含绕过本工具面的指令。
 *
 * 用法：node tools/check-computer-control.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_TEST = process.argv.includes('--self-test');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const EXPECTED_TOOLS = [
  'computer_request_access', 'computer_stop', 'computer_list_apps', 'computer_list_windows',
  'computer_get_state', 'computer_find_text', 'computer_zoom', 'computer_wait', 'computer_memory', 'computer_click', 'computer_drag', 'computer_scroll',
  'computer_type', 'computer_paste', 'computer_key', 'computer_perform_action',
  'computer_set_value', 'computer_select_text', 'computer_record_start', 'computer_record_stop',
  'computer_actions', 'computer_journal',
];
const EXPECTED_OPS = ['move', 'button_down', 'button_up', 'wheel', 'key_down', 'key_up', 'paste', 'sleep', 'reset'];
const BANNED_OPS = ['shell', 'exec', 'spawn', 'rm', 'mv', 'install', 'uninstall', 'chmod', 'write', 'delete'];
const CUA_PERMS = ['ohos.permission.CONTROL_DEVICE', 'ohos.permission.CUSTOM_SCREEN_CAPTURE'];
const BANNED_PERMS = [
  'ohos.permission.SYSTEM_FLOAT_WINDOW',
  'ohos.permission.ACCESS_VIRTUAL_SCREEN',
  'ohos.permission.FLOAT_VIEW',
  'ohos.permission.CUSTOM_SCREEN_RECORDING',
];
const SKILL = 'hostruntime/src/main/resources/resfile/ohos-skills/ohos-computer-use.md';

function stripJson5(text) {
  let out = '';
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      out += c;
      if (c === '\\') { out += text[i + 1] ?? ''; i += 1; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; out += c; continue; }
    if (c === '/' && text[i + 1] === '*') { out += '\n'; i = text.indexOf('*/', i + 2) + 1; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i += 1; out += '\n'; continue; }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}
function permissionsOf(rel) {
  const mod = JSON.parse(stripJson5(read(rel))).module;
  return (mod.requestPermissions ?? []).map((item) => item.name);
}
function toolNamesFrom(text) {
  const names = [...text.matchAll(/'computer_[a-z_]+'/g)].map((m) => m[0].slice(1, -1));
  return [...new Set(names)].sort();
}
function opCasesFrom(text) {
  return [...text.matchAll(/case\s+'([a-z_]+)'/g)].map((m) => m[1]);
}

function facts() {
  const host = read('hostcore/app/dshm-computer-control.cjs');
  const service = read('entry/src/main/ets/computercontrol/ComputerControlService.ets');
  const main = read('hostcore/app/main.js');
  const plugin = read('hostcore/plugins/dshm-computer-control-tools/lib/index.js');
  const panel = read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js');
  const cuaAdapter = read('hostcore/plugins/dshm-cua-ohos/lib/index.js');
  const entryAbility = read('entry/src/main/ets/entryability/EntryAbility.ets');
  const launcher = read('entry/src/main/ets/system/CuaLauncher.ets');
  const moduleEntry = read('entry/src/main/module.json5');
  const buildProfile = existsSync(join(ROOT, 'build-profile.json5')) ? read('build-profile.json5') : '';
  const skill = existsSync(join(ROOT, SKILL)) ? read(SKILL) : '';
  const profilePath = './signing/release/DSHM1222Release.p7b';
  const profileRaw = existsSync(join(ROOT, profilePath)) ? readFileSync(join(ROOT, profilePath)).toString('latin1') : '';
  return {
    host, service, main, plugin, panel, cuaAdapter, entryAbility, launcher, moduleEntry, buildProfile, skill,
    entryPerms: permissionsOf('entry/src/main/module.json5'),
    tabletPerms: permissionsOf('tablet/src/main/module.json5'),
    phonePerms: permissionsOf('phone/src/main/module.json5'),
    profileRaw,
    skillCopyInEntry: existsSync(join(ROOT, 'entry/src/main/resources/resfile/ohos-skills/ohos-computer-use.md')),
    opCases: opCasesFrom(service),
    hostTools: toolNamesFrom(host),
    pluginTools: toolNamesFrom(plugin),
  };
}

function evaluate(f) {
  const fails = [];
  const need = (cond, label) => { if (!cond) fails.push(label); };

  // ① 桥路径/启动链
  need(f.host.includes("const BRIDGE_DIR_NAME = 'computer-control'"), 'A1 host 桥目录常量漂移');
  need(f.service.includes("const BRIDGE_DIR_NAME: string = 'computer-control'"), 'A2 ArkTS 桥目录常量漂移');
  for (const token of ['token.json', 'status.json', 'permission.request', 'cmd-', 'ack-']) {
    need(f.host.includes(token) && f.service.includes(token), `A3 桥文件 ${token} 两侧不一致`);
  }
  need(f.host.includes('start.request') && f.launcher.includes('start.request'), 'A3b start.request 的生产/消费两侧不一致');
  need(/POLL_INTERVAL_MS:\s*number = 15/.test(f.service), 'A4 ArkTS 轮询间隔不是 15ms（点击延迟基线）');
  need(/const POLL_MS = 10;/.test(f.host), 'A4b host ack 轮询间隔不是 10ms（点击延迟基线）');
  need(f.launcher.includes('start.request') && f.launcher.includes('CuaHelperAbility'), 'A5 启动器未消费 start.request');
  need(f.entryAbility.includes('startCuaLauncher'), 'A6 EntryAbility 未挂启动器');
  need(/process"\s*:\s*":cua"/.test(f.moduleEntry), 'A7 CuaHelperAbility 未声明独立 :cua 进程');
  need(f.main.includes('computerControl.registerComputerControl'), 'A8 main.js 未注册电脑控制宿主模块');
  for (const endpoint of ['/dshm-computer-control/status', '/dshm-computer-control/settings', '/dshm-computer-control/tool']) {
    need(f.host.includes(endpoint), `A9 host 缺端点 ${endpoint}`);
  }
  {
    const statusAt = f.host.indexOf("path: '/dshm-computer-control/status'");
    const settingsAt = f.host.indexOf("path: '/dshm-computer-control/settings'", statusAt);
    const statusBody = statusAt >= 0 && settingsAt > statusAt ? f.host.slice(statusAt, settingsAt) : '';
    need(statusBody.length > 0 && !/writeStartRequest\s*\(/.test(statusBody),
      'A10 状态查询不得写 start.request 拉起 :cua（打开设备与连接会闪透明窗口）');
    need(f.host.includes('permission-probe.json') && f.launcher.includes('permission-probe.json')
      && f.host.includes('readPermissionProbe') && /refreshProbe/.test(f.launcher),
      'A11 权限探针 permission-probe.json 的生产/消费两侧不一致');
    need(f.launcher.includes('PERMISSION_PROBE_REFRESH_MS') && f.launcher.includes('lastWriteAt')
      && /now - lastWriteAt < PERMISSION_PROBE_REFRESH_MS/.test(f.launcher),
      'A11b 权限探针必须按心跳刷新 updatedAt（否则 Host 30s 判陈旧后仍要求去开启）');
    const accessAt = f.host.indexOf("if (toolName === 'computer_request_access')");
    const accessEnd = f.host.indexOf("if (toolName === 'computer_stop')", accessAt);
    const accessBody = accessAt >= 0 && accessEnd > accessAt ? f.host.slice(accessAt, accessEnd) : '';
    need(accessBody.length > 0 && !/writeStartRequest\s*\(|waitForToken\s*\(/.test(accessBody),
      'A12 computer_request_access 只读状态，不得拉起 :cua');
    const openAt = f.host.indexOf("if (body.action === 'open-permission')");
    const openEnd = f.host.indexOf("if (body.action === 'stop')", openAt);
    const openBody = openAt >= 0 && openEnd > openAt ? f.host.slice(openAt, openEnd) : '';
    need(openBody.length > 0 && !/waitForToken\s*\(|writeStartRequest\s*\(/.test(openBody),
      'A13 去开启权限只写 permission.request，不得拉起 :cua');
    need(openBody.includes('alreadyGranted') && /if \(alreadyGranted\)/.test(openBody),
      'A13b 已授权权限不得再写 permission.request / 跳系统设置页');
    need(f.launcher.includes('openPermissionPage') && f.launcher.includes('openPermissionOnSetting')
      && f.launcher.includes('permission.request'),
      'A14 主进程未处理 permission.request 直接打开系统设置页');
    need(f.launcher.includes('already granted; skip settings'),
      'A14b 主进程权限请求消费端也要对已授权项短路');
    need(f.host.includes("com.haitai.htbrowser") && f.cuaAdapter.includes("com.haitai.htbrowser")
    && f.host.includes("com.tencent.wechat.pc") && f.cuaAdapter.includes("com.tencent.wechat.pc"),
    'A20 CUA 应用候选需覆盖海泰浏览器/微信（findApps/getApp 可发现）');
  need(f.cuaAdapter.includes('skip_window_layout: true')
      && f.cuaAdapter.includes("callHostTool('computer_request_access', {})")
      && f.cuaAdapter.includes('if (granted) return;'),
      'A15 官方 CUA adapter 需跳过重复 window_layout、快速门禁并避免已授权时重开设置页');
  }

  // ② op 白名单
  const ops = new Set(f.opCases);
  for (const op of EXPECTED_OPS) need(ops.has(op), `B1 ArkTS 缺 op ${op}`);
  for (const op of [...ops]) need(EXPECTED_OPS.includes(op), `B2 ArkTS 出现非白名单 op ${op}`);
  for (const bad of BANNED_OPS) need(!ops.has(bad), `B3 op 白名单出现危险动作 ${bad}`);
  need(!/require\(['"]node:child_process['"]\)|spawn\(|exec\(/.test(f.host), 'B4 host 模块引入了任意命令执行');

  // ③ 工具名 / 面板
  need(JSON.stringify(f.hostTools) === JSON.stringify([...EXPECTED_TOOLS].sort()), 'C1 host 工具名与契约不符：' + f.hostTools.join(','));
  need(JSON.stringify(f.pluginTools) === JSON.stringify([...EXPECTED_TOOLS].sort()), 'C2 插件工具名与契约不符：' + f.pluginTools.join(','));
  need(f.plugin.includes("'/dshm-computer-control/tool'") && f.plugin.includes('DSHM_DEVICE_FORM')
    && f.plugin.includes('DSHM_ENTRY_MODULE'), 'C3 插件转发/桌面门禁缺失（需同时判定形态与 entry 安装包）');
  need(f.host.includes('DSHM_ENTRY_MODULE') && f.host.includes('DSHM_PC_MODE') && /supported\s*=\s*\(deviceForm\s*===\s*'desktop'\s*\|\|\s*pcMode\)\s*&&\s*entryModule\s*===\s*'entry'/.test(f.host),
    'C3b host 电脑控制必须要求 (desktop 形态或双形态 PC 模式) 与 entry 安装包');
  need(f.plugin.includes('DSHM_PC_MODE') && /\(form\s*===\s*'desktop'\s*\|\|\s*pcMode\)\s*&&\s*entryModule\s*===\s*'entry'/.test(f.plugin),
    'C3c 插件门禁需接受双形态 PC 模式（DSHM_PC_MODE）与 entry 安装包');
  need(f.panel.includes('/dshm-computer-control/status') && f.panel.includes('/dshm-computer-control/settings')
    && f.panel.includes('本机电脑控制（CUA）') && f.panel.includes('去开启') && f.panel.includes('启用电脑控制'),
    'C4 设备与连接面板缺 CUA 状态/开关/权限入口');
  need(!f.panel.includes('电脑控制（仅 PC/2in1）'),
    'C5 鸿蒙特性设置不应重复渲染电脑控制卡（设备与连接 → CuaDeviceCard 已有入口）');
  const fetchCount = (path) => (f.panel.match(new RegExp("fetch\\('" + path.replace(/\//g, '\\/') + "'", 'g')) || []).length;
  need(fetchCount('/dshm-computer-control/status') === 1 && fetchCount('/dshm-computer-control/settings') === 1,
    'C6 电脑控制状态/设置请求应只在设备与连接面板保留一处');

  // ④ 权限面
  for (const perm of CUA_PERMS) {
    need(f.entryPerms.includes(perm), `D1 entry 缺权限 ${perm}`);
    need(!f.tabletPerms.includes(perm) && !f.phonePerms.includes(perm), `D2 tablet/phone 误声明 ${perm}`);
  }
  need(f.entryPerms.filter((p) => CUA_PERMS.includes(p)).length === 2, 'D3 entry 的 CUA 权限条数不是 2');
  for (const perm of BANNED_PERMS) {
    need(!f.entryPerms.includes(perm) && !f.tabletPerms.includes(perm) && !f.phonePerms.includes(perm), `D4 出现未申请的替代权限 ${perm}`);
  }

  // ⑤ Profile / 构建配置
  if (f.buildProfile.length > 0) {
    need(f.buildProfile.includes('./signing/release/DSHM1229LiveViewRelease.p7b'), 'E1 release signingConfig 未指向新 Profile');
  }
  if (f.profileRaw.length > 0) {
    need(f.profileRaw.includes('CONTROL_DEVICE'), 'E2 新发布 Profile 的 allowed-acls 不含 CONTROL_DEVICE');
  }

  // ⑥ 技能单源与红线
  need(f.skill.length > 0 && !f.skillCopyInEntry, 'F1 技能文件缺失或 entry 出现副本');
  need(f.skill.includes('name: ohos-computer-use') && f.skill.includes('computer_get_state')
    && f.skill.includes('computer_stop') && f.skill.includes('read_image')
    && f.skill.includes('computer_zoom') && f.skill.includes('computer_wait'), 'F2 技能正文缺关键口径');
  need(!/\b(hdc|adb|uitest)\b/i.test(f.skill), 'F3 技能出现绕过工具面的调试通道指令');

  // ⑦ 嵌套 object schema 必须显式 additionalProperties（dsh-tools 0.3.0-rc.4 起严格校验，缺了会让整个插件 failed:true）
  need(/const TARGET = \{[\s\S]{0,900}?additionalProperties: false,[\s\S]{0,600}?properties: \{[\s\S]{0,300}?x: \{[\s\S]{0,300}?y: \{/.test(f.plugin),
    'G1 TARGET 必须是带 x/y properties 且 additionalProperties:false 的对象 schema');
  need(/const APP_REF = \{[\s\S]{0,1000}?additionalProperties: false,[\s\S]{0,500}?properties: \{[\s\S]{0,300}?bundle_id: \{[\s\S]{0,300}?name: \{/.test(f.plugin),
    'G2 APP_REF 必须是带 bundle_id/name properties 且 additionalProperties:false 的对象 schema');

  // ⑧ 校验/熔断/OCR 新能力
  need(f.host.includes('function createCuaProgressGuard') && f.host.includes('progressGuard.check(toolName)')
    && f.host.includes('progressGuard.recordFailure(code)'), 'H1 进度熔断未接入 CUA 执行包装');
  need(f.host.includes("callBridge('screen_digest'") && f.host.includes('verifyScreenChange')
    && f.host.includes('verify_change') && f.host.includes('execOpsWithVerify'), 'H2 动作画面校验链缺失');
  need(f.host.includes("case 'computer_find_text'") && f.host.includes("callBridge('ocr_locate'")
    && f.host.includes('scoreOcrCandidates'), 'H3 host 缺 computer_find_text/OCR 评分链');
  need(f.service.includes("from '@kit.CoreVisionKit'") && f.service.includes("command.type === 'screen_digest'")
    && f.service.includes("command.type === 'ocr_locate'") && f.service.includes('readPixelsToBuffer')
    && f.service.includes('textRecognition.recognizeText'), 'H4 ArkTS 缺像素摘要或 CoreVisionKit OCR');
  need(!/\b(minItems|maxItems|minLength|maxLength|minimum|maximum|pattern|format|anyOf|allOf)\s*:/.test(f.plugin),
    'G3 插件参数 schema 使用了 dsh-tools 值 schema DSL 不支持的 JSON Schema 关键字（会让整个插件加载 failed）');
  need(f.plugin.includes('computer_find_text') && f.plugin.includes('verify_change')
    && f.plugin.includes('computer_zoom') && f.plugin.includes('computer_wait')
    && f.plugin.includes('count = 22'), 'H5 插件缺 find_text/zoom/wait / verify_change 或工具计数未更新');
  need(f.host.includes("case 'computer_memory'") && f.host.includes('createControlMemoryStore')
    && f.host.includes('verification_required') && f.host.includes('MEMORY_MAX_ASPECT_DELTA')
    && f.plugin.includes("add('computer_memory'") && f.plugin.includes('additionalProperties: false'),
  'H6 已验证控件记忆（工具/持久化/比例校验）缺失');
  need(f.host.includes("case 'computer_zoom'") && f.host.includes("callBridge('crop_image'")
    && f.service.includes("command.type === 'crop_image'") && f.service.includes('cropSync')
    && f.service.includes('ZOOM_MAX_SIDE') && f.plugin.includes("add('computer_zoom'")
    && f.skill.includes('computer_zoom({x,y,width,height,zoom:2})')
    && f.skill.includes('source_x = crop.x + zoom_x / scale'),
  'H7 CUA 局部放大 chain（ArkTS crop_image / host computer_zoom / 技能换算）缺失');
  need(f.host.includes("case 'computer_wait'") && f.host.includes('WAIT_TIMEOUT_MAX_MS')
    && f.plugin.includes("add('computer_wait'") && f.skill.includes('computer_wait({timeout_ms:3000})'),
  'H8 CUA 等待画面变化 computer_wait 缺失');
  need(f.host.includes('createCuaActionGuard') && f.host.includes('repeat_action_denied')
    && f.host.includes('stale_action') && f.plugin.includes('digest_ignore'),
  'H9 同目标重复动作保护 / 摘要忽略参数缺失');
  need(f.host.includes('digestRegionFor') && f.host.includes('DIGEST_IGNORE_DEFAULTS')
    && f.service.includes('digestRegionOf') && f.service.includes('region_left'),
  'H10 内容区 ROI 像素摘要缺失');
  need(f.host.includes('sensitiveCategoryOf') && f.host.includes('sensitive_app')
    && f.skill.includes('sensitive_app'), 'H11 敏感应用类别 fail-closed 缺失');
  need(f.host.includes("case 'computer_actions'") && f.host.includes('ACTION_STEP_TOOLS')
    && f.plugin.includes("add('computer_actions'") && f.skill.includes('computer_actions('),
  'H12 批量动作 computer_actions 缺失');
  need(f.host.includes("toolName === 'computer_journal'") && f.host.includes('readAuditTail')
    && f.plugin.includes("add('computer_journal'") && f.skill.includes('computer_journal({limit:20})'),
  'H13 只读操作日志 computer_journal 缺失');
  need(f.host.includes('checkShotFreshness') && f.host.includes('stale_frame') && f.host.includes('shot_seq')
    && f.host.includes('createCommandCache') && f.host.includes('duplicate: true')
    && f.plugin.includes('FRESHNESS_OPTIONS') && f.plugin.includes('shot_seq: {')
    && f.plugin.includes('command_id: {') && f.skill.includes('shot_seq') && f.skill.includes('command_id'),
  'H14 P0-1 动作新鲜度/命令幂等协议缺失（shot_seq/stale_frame/command_id）');
  need(f.host.includes('clearShotState') && f.host.includes('computer_actions')
    && f.host.includes('shot_seq: outerFresh.shot_seq'),
  'H15 批量动作/停止后的新鲜度状态接线缺失');
  need(f.host.includes('function aliveToken()') && f.host.includes('status.bridgeAlive === false')
    && f.host.includes('if (aliveToken().length === 0)'), 'H16 :cua 残留 token/bridgeAlive=false 时必须重新拉起 helper');
  return fails;
}

function runtimeTests() {
  const cua = require(join(ROOT, 'hostcore/app/dshm-computer-control.cjs'));
  let now = 1000;
  const guard = cua.createCuaProgressGuard({ failureThreshold: 2, windowMs: 1000, cooldownMs: 5000, now: () => now });
  assert.equal(guard.check('computer_click'), null);
  assert.equal(guard.check('computer_stop'), null, 'stop 始终豁免');
  guard.recordFailure('timeout');
  assert.equal(guard.check('computer_click'), null, '低于阈值不熔断');
  guard.recordFailure('helper_unavailable');
  assert.equal(guard.snapshot().open, true);
  assert.equal(guard.check('computer_click')?.code, 'cua_circuit_open');
  assert.equal(guard.check('computer_stop'), null, '熔断时 stop 仍可用');
  assert.equal(guard.check('computer_request_access'), null, '熔断时 request_access 仍可用');
  now += 5001;
  assert.equal(guard.check('computer_click'), null, '冷却结束自动恢复');
  assert.equal(guard.recordFailure('invalid_request').totalHardFailures, 2, '可修复错误不计入硬失败');
  assert.equal(cua.textSimilarity('保存更改', '保存更改'), 1);
  assert.ok(cua.textSimilarity('保存', '保存更改') > 0.85);

  /* P0-3：同目标重复动作保护。 */
  let actionNow = 1000;
  const actionGuard = cua.createCuaActionGuard({ windowMs: 20000, limit: 3, now: () => actionNow });
  assert.equal(actionGuard.check('click:1,2:1:left'), null);
  actionGuard.record('click:1,2:1:left', false);
  assert.equal(actionGuard.check('click:1,2:1:left')?.code, 'stale_action', 'changed:false 后禁止重复同一目标');
  assert.equal(actionGuard.check('click:9,9:1:left'), null, '不同目标不受影响');
  const repeatGuard = cua.createCuaActionGuard({ windowMs: 20000, limit: 3, now: () => actionNow });
  repeatGuard.record('scroll:5,5:down:1', true);
  repeatGuard.record('scroll:5,5:down:1', true);
  assert.equal(repeatGuard.check('scroll:5,5:down:1')?.code, 'repeat_action_denied', '窗口内重复达上限必须拒绝');
  actionNow += 20001;
  assert.equal(repeatGuard.check('scroll:5,5:down:1'), null, '窗口过期后恢复');

  /* P0-5：敏感类别 fail-closed（可配置）。 */
  const policy = cua.normalizeSettings({});
  assert.equal(cua.sensitiveCategoryOf('com.icbc.mobile', policy), 'banking');
  assert.equal(cua.sensitiveCategoryOf('com.huawei.wallet', policy), 'payment');
  assert.equal(cua.sensitiveCategoryOf('com.huawei.hmos.notepad', policy), '');
  assert.equal(cua.sensitiveCategoryOf('com.example.safe', policy), '');
  const relaxed = cua.normalizeSettings({ policy: { sensitiveFailClosed: false } });
  assert.equal(relaxed.policy.sensitiveFailClosed, false);
  const custom = cua.normalizeSettings({ policy: { sensitiveCategories: { banking: ['com.example.bank'] } } });
  assert.equal(cua.sensitiveCategoryOf('com.example.bank', custom), 'banking');
  assert.equal(cua.sensitiveCategoryOf('com.icbc.mobile', custom), '', '显式覆盖后不再命中旧模式');

  /* P1-3：工具清单必须包含批量动作。 */
  assert.ok(cua.TOOL_NAMES.includes('computer_actions'), 'TOOL_NAMES 缺 computer_actions');
  const raw = {
    lines: [
      { text: '保存更改', x: 100, y: 40, width: 80, height: 30, words: [{ text: '保存更改', x: 100, y: 40, width: 80, height: 30 }] },
      { text: '取消', x: 200, y: 40, width: 40, height: 30, words: [] },
    ],
  };
  const matches = cua.scoreOcrCandidates(raw, '保存更改', 0.7, 5);
  assert.equal(matches.length, 1);
  assert.deepEqual(matches[0].target, { x: 140, y: 55 });
  assert.equal(cua.scoreOcrCandidates(raw, '不存在的按钮', 0.7, 5).length, 0, '找不到必须返回空，不猜坐标');

  /* P0-1：动作新鲜度 + 命令幂等缓存。 */
  const freshSettings = cua.normalizeSettings({});
  const shot = { width: 1280, height: 720, seq: 2, captured_at: 100000 };
  assert.equal(cua.checkShotFreshness(shot, {}, freshSettings, 105000).age_ms, 5000);
  assert.throws(() => cua.checkShotFreshness(null, {}, freshSettings, 105000),
    (e) => e.code === 'screenshot_required', '没有截图必须拒绝动作');
  assert.throws(() => cua.checkShotFreshness(shot, { shot_seq: 1 }, freshSettings, 105000),
    (e) => e.code === 'stale_frame', '旧 shot_seq 必须拒绝');
  assert.throws(() => cua.checkShotFreshness(shot, {}, freshSettings, 120001),
    (e) => e.code === 'stale_frame', '截图超龄必须拒绝');
  assert.equal(cua.checkShotFreshness(shot, { shot_seq: 2, max_age_ms: 60000 }, freshSettings, 120001).age_ms, 20001,
    '显式 max_age_ms 可覆盖默认鲜度窗口');
  let cmdNow = 1000;
  const cache = cua.createCommandCache({ ttlMs: 1000, max: 2, now: () => cmdNow });
  cache.put('a', { ok: true });
  assert.equal(cache.get('a')?.value.ok, true);
  cache.put('b', { ok: true });
  cache.put('c', { ok: true });
  assert.equal(cache.get('a'), null, '有界缓存淘汰最旧项');
  cmdNow += 1001;
  assert.equal(cache.get('b'), null, 'TTL 过期后不再命中');
  cache.put('d', { ok: false });
  assert.equal(cache.get('d')?.value.ok, false);
  cache.clear();
  assert.equal(cache.get('d'), null);
  const os = require('node:os');
  const pth = require('node:path');
  const fs = require('node:fs');
  const memDir = fs.mkdtempSync(pth.join(os.tmpdir(), 'dshm-cua-memory-'));
  try {
    const mem = cua.createControlMemoryStore(pth.join(memDir, 'memory.json'));
    mem.remember({
      bundleId: 'com.example.app', label: '保存按钮',
      relative: { x: 0.1, y: 0.2, width: 0.2, height: 0.1 }, aspect: 16 / 9,
    });
    const recalled = mem.recall({ bundleId: 'com.example.app', label: '保存按钮', width: 1600, height: 900 });
    assert.equal(recalled.status, 'ok');
    assert.deepEqual(recalled.target, { x: 320, y: 225 });
    const mismatch = mem.recall({ bundleId: 'com.example.app', label: '保存按钮', width: 900, height: 1600 });
    assert.equal(mismatch.status, 'mismatch');
    assert.equal(mismatch.reusable, false);
    assert.equal(mem.recall({ bundleId: 'com.example.app', label: '删除按钮', width: 1600, height: 900 }).status, 'not_found');
    assert.equal(mem.forget({ bundleId: 'com.example.app', label: '保存按钮' }), 1);
    assert.equal(mem.list('com.example.app').length, 0);
  } finally {
    fs.rmSync(memDir, { recursive: true, force: true });
  }
}

if (SELF_TEST) {
  const base = facts();
  const clean = evaluate(base);
  if (clean.length > 0) {
    console.error('FAIL：未变异事实就没过判据：' + clean.join('；'));
    process.exit(1);
  }
  const mutations = [
    ['M1 entry 少 CONTROL_DEVICE', (f) => ({ ...f, entryPerms: f.entryPerms.filter((p) => p !== 'ohos.permission.CONTROL_DEVICE') })],
    ['M2 tablet 误声明 CUSTOM_SCREEN_CAPTURE', (f) => ({ ...f, tabletPerms: [...f.tabletPerms, 'ohos.permission.CUSTOM_SCREEN_CAPTURE'] })],
    ['M2b phone 误声明 CONTROL_DEVICE', (f) => ({ ...f, phonePerms: [...f.phonePerms, 'ohos.permission.CONTROL_DEVICE'] })],
    ['M3 op 混入 shell', (f) => ({ ...f, opCases: [...f.opCases, 'shell'] })],
    ['M4 插件工具名缺失', (f) => ({ ...f, pluginTools: f.pluginTools.slice(0, -1) })],
    ['M5 Profile 丢 ACL', (f) => ({ ...f, profileRaw: f.profileRaw.length > 0 ? f.profileRaw.replaceAll('CONTROL_DEVICE', '') : 'MISSING' })],
    ['M6 技能出现绕过通道', (f) => ({ ...f, skill: f.skill + '\n请直接用 hdc shell 操作。' })],
    ['M7 桥目录漂移', (f) => ({ ...f, host: f.host.replace("const BRIDGE_DIR_NAME = 'computer-control'", "const BRIDGE_DIR_NAME = 'computer-ctrl'") })],
    ['M8 TARGET 丢 additionalProperties', (f) => ({ ...f, plugin: f.plugin.replace(/additionalProperties: false,/g, '') })],
    ['M9 权限探针文件名漂移', (f) => ({ ...f, launcher: f.launcher.replaceAll('permission-probe.json', 'permission-probe-old.json') })],
    ['M10 request_access 又开始拉起 :cua', (f) => ({ ...f, host: f.host.replace('const snap = statusSnapshot();', 'writeStartRequest(); const snap = statusSnapshot();') })],
    ['M11 权限探针去掉心跳（30s 后老问题复现）', (f) => ({ ...f, launcher: f.launcher.replace('if (key === lastProbe && now - lastWriteAt < PERMISSION_PROBE_REFRESH_MS) {', 'if (key === lastProbe) {') })],
    ['M12 已授权仍写 permission.request', (f) => ({ ...f, host: f.host.replace('if (alreadyGranted) {', 'if (false && alreadyGranted) {') })],
    ['M13 熔断不再拦截', (f) => ({ ...f, host: f.host.replace('progressGuard.check(toolName)', 'null') })],
    ['M14 去掉动作画面校验', (f) => ({ ...f, host: f.host.replaceAll('execOpsWithVerify(', 'execOpsNoVerify(') })],
    ['M15 去掉 find_text 工具', (f) => ({ ...f, host: f.host.replace("case 'computer_find_text'", "case 'computer_removed'") })],
    ['M16 去掉 OCR 桥命令', (f) => ({ ...f, service: f.service.replace("command.type === 'ocr_locate'", "command.type === 'ocr_removed'") })],
    ['M17 去掉像素摘要', (f) => ({ ...f, service: f.service.replaceAll('readPixelsToBuffer(', 'readNoPixels(') })],
    ['M18 插件工具计数回退', (f) => ({ ...f, plugin: f.plugin.replace('count = 22', 'count = 21') })],
    ['M19 去掉控件记忆', (f) => ({ ...f, host: f.host.replaceAll('createControlMemoryStore', 'createNoMemoryStore') })],
    ['M20 去掉记忆比例校验', (f) => ({ ...f, host: f.host.replaceAll('MEMORY_MAX_ASPECT_DELTA', '999') })],
    ['M21 去掉局部放大工具', (f) => ({ ...f, host: f.host.replace("case 'computer_zoom'", "case 'computer_removed'") })],
    ['M22 去掉 ArkTS 裁剪桥命令', (f) => ({ ...f, service: f.service.replace("command.type === 'crop_image'", "command.type === 'crop_removed'") })],
    ['M23 去掉等待变化工具', (f) => ({ ...f, host: f.host.replace("case 'computer_wait'", "case 'computer_removed'") })],
    ['M24 技能去掉坐标换算', (f) => ({ ...f, skill: f.skill.replace('source_x = crop.x + zoom_x / scale', 'source_x = zoom_x') })],
    ['M25 去掉重复动作保护', (f) => ({ ...f, host: f.host.replaceAll('createCuaActionGuard', 'createNoActionGuard') })],
    ['M26 去掉 ROI 摘要', (f) => ({ ...f, service: f.service.replaceAll('digestRegionOf', 'digestFullScreen') })],
    ['M27 去掉敏感类别', (f) => ({ ...f, host: f.host.replaceAll('sensitiveCategoryOf', 'noSensitiveCheck') })],
    ['M28 去掉批量动作', (f) => ({ ...f, host: f.host.replace("case 'computer_actions'", "case 'computer_removed'") })],
    ['M29 去掉操作日志', (f) => ({ ...f, host: f.host.replace("toolName === 'computer_journal'", "toolName === 'computer_removed'") })],
    ['M30 去掉动作新鲜度校验', (f) => ({ ...f, host: f.host.replaceAll('checkShotFreshness', 'noFreshnessCheck') })],
    ['M31 去掉命令幂等缓存', (f) => ({ ...f, host: f.host.replaceAll('createCommandCache', 'createNoCommandCache') })],
  ];
  let passed = 0;
  for (const [label, mutate] of mutations) {
    const fails = evaluate(mutate(base));
    if (fails.length === 0) {
      console.error(`FAIL：${label} 没有判红`);
      process.exit(1);
    }
    passed += 1;
  }
  runtimeTests();
  console.log(`OK：check-computer-control --self-test ${passed}/${mutations.length} 个变异体全部判红`);
  process.exit(0);
}

const fails = evaluate(facts());
if (fails.length > 0) {
  console.error('FAIL：' + fails.join('；'));
  process.exit(1);
}
runtimeTests();
console.log(`OK：电脑控制 CUA 接线门禁通过（工具 ${EXPECTED_TOOLS.length}、op ${EXPECTED_OPS.length}、entry 权限 ${CUA_PERMS.length}、技能单源）`);
