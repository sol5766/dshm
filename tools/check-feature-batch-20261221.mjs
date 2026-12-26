#!/usr/bin/env node
/**
 * 2026-12-21 批次静态门禁：
 *   F1 服务卡片（4×4 + 定时刷新 + 会话清理）
 *   F3 系统相机拍照入会话（不新增 CAMERA 权限）
 *   F4 快捷方式（修正 tablet 目标模块 + 最近会话 / 任务状态）
 *   F6 通知角标 + 最多两个动作按钮（打开会话 / 停止任务）
 *   闪控球 PC 白方块回归（宿主透明窗 + overlay 去 systemMaterial + 前台隐藏）
 *
 * 只做源码/配置层断言；真机表现仍需设备验收。
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const mods = ['entry', 'tablet', 'phone'];
let fail = 0;
const ok = (cond, label) => {
  if (cond) console.log('  PASS  ' + label);
  else { fail++; console.log('  FAIL  ' + label); }
};

console.log('# 2026-12-21 批次（F1/F3/F4/F6 + 闪控球回归）');

// F1
for (const mod of mods) {
  const cfg = JSON.parse(read(`${mod}/src/main/resources/base/profile/form_config.json`));
  const form = cfg.forms?.[0] ?? {};
  ok(form.updateEnabled === true && form.updateDuration === 1
    && form.supportDimensions?.includes('2*2') && form.supportDimensions?.includes('2*4')
    && form.supportDimensions?.includes('4*4'), `${mod} 卡片 4*4 + 30min 定时刷新`);
  ok(read(`${mod}/src/main/ets/form/pages/UsageCard.ets`).includes('open-session'),
    `${mod} 卡片点击直达会话`);
  ok(read(`${mod}/src/main/ets/form/CardState.ets`).includes('formDimension')
    && read(`${mod}/src/main/ets/form/UsageFormAbility.ets`).includes('loadFormDimension'),
    `${mod} 卡片尺寸档透传（4*4 排版）`);
}
ok(read('hostcore/app/main.js').includes('cardSessionStillExists')
  && read('hostcore/app/main.js').includes('sessionCleanupTimer'),
  'Host 会话删除后清空卡片会话');

// F3
ok(existsSync(join(ROOT, 'platform/src/main/ets/system/CameraPicker.ets')), 'CameraPicker 平台封装存在');
{
  const cam = read('platform/src/main/ets/system/CameraPicker.ets');
  ok(cam.includes('cameraPicker.pick') && !cam.includes('ohos.permission.CAMERA'),
    '相机使用 cameraPicker 且不申请 CAMERA 权限');
  /* PickerProfile 实测运行时字段只读：new + 属性赋值会在拉相机前抛
     "Cannot assign to read only property"（表现为点拍照按钮完全没反应）。按官方对象字面量构造。 */
  ok(cam.includes('cameraPosition: camera.CameraPosition.CAMERA_POSITION_BACK')
    && cam.includes('saveUri: fileUri.getUriFromPath(path)')
    && !cam.includes('new cameraPicker.PickerProfile()'),
    'PickerProfile 用对象字面量构造（不写只读字段）');
}
for (const mod of mods) {
  const web = read(`${mod}/src/main/ets/pages/WebApp.ets`);
  ok(web.includes('CAMERA_SHIM_JS') && web.includes("'startCamera'") && web.includes('runTakePhoto'),
    `${mod} Web 壳拍照入口接线`);
  const moduleJson = read(`${mod}/src/main/module.json5`);
  ok(!/"name"\s*:\s*"ohos\.permission\.CAMERA"/.test(moduleJson), `${mod} 未新增 CAMERA 权限`);
}
ok(read('phone/src/main/ets/mobile/MobileShell.ets').includes('takePhoto')
  && read('phone/src/main/ets/mobile/MobileShell.ets').includes('addPhoto'),
  'phone 原生壳拍照入口接线');

// F4
for (const mod of mods) {
  const cfg = JSON.parse(read(`${mod}/src/main/resources/base/profile/shortcuts_config.json`));
  const list = cfg.shortcuts ?? [];
  const actions = list.map((s) => s?.wants?.[0]?.parameters?.dshAction);
  ok(list.length >= 3 && actions.includes('new-session') && actions.includes('open-last-session')
    && actions.includes('open-task-status'), `${mod} 快捷方式动作齐全`);
  ok(list.every((s) => s?.wants?.[0]?.moduleName === mod && s?.wants?.[0]?.bundleName === 'com.dshm.dshclient'),
    `${mod} 快捷方式目标模块正确`);
  const web = read(`${mod}/src/main/ets/pages/WebApp.ets`);
  ok(web.includes("id === 'open-last-session'") && web.includes("id === 'open-task-status'")
    && web.includes('showTaskStatus'), `${mod} applyLaunchAction 处理新快捷方式`);
}
ok(read('phone/src/main/ets/mobile/MobileShell.ets').includes('consumeNativeLaunchAction')
  && read('phone/src/main/ets/mobile/MobileShell.ets').includes("id === 'open-last-session'"),
  'phone 原生壳处理快捷方式动作');

// F6
const nc = read('platform/src/main/ets/notify/NotificationCenter.ets');
ok(nc.includes('setBadgeNumber') && nc.includes('liveDecision') && nc.includes('syncBadge'),
  '通知角标按待决通知绝对值同步');
ok(nc.includes('actionButtons') && nc.includes('buildActionButtons')
  && nc.includes("'打开会话'") && nc.includes("'停止任务'"),
  '通知动作按钮：打开会话 / 停止任务（最多 2 个）');
ok(nc.includes('includeStop') && !nc.includes("'复制结果'"), '不提供第三个复制结果按钮');
for (const mod of mods) {
  const web = read(`${mod}/src/main/ets/pages/WebApp.ets`);
  ok(web.includes("id === 'stop-task'") && web.includes('runStopTaskAction'),
    `${mod} Web 壳处理停止任务动作`);
}
ok(read('phone/src/main/ets/mobile/MobileShell.ets').includes("id === 'stop-task'")
  && read('phone/src/main/ets/mobile/MobileShell.ets').includes('cancelTurn(sid)'),
  'phone 原生壳处理停止任务动作');
ok(read('appstate/src/main/ets/store/SessionHub.ets').includes('cancelTurn(sessionIdOverride?: string)'),
  'SessionHub 支持按通知会话 id 取消');

// 移动端输入法/输入框体验：RESIZE 避让 + 原生草稿双向绑定
for (const mod of mods) {
  ok(read(`${mod}/src/main/ets/pages/WebApp.ets`).includes('setKeyboardAvoidMode(KeyboardAvoidMode.RESIZE)'),
    `${mod} 使用 RESIZE 键盘避让（输入框贴底跟随键盘，不悬停回弹）`);
}
ok(read('phone/src/main/ets/mobile/MobileShell.ets').includes('$this.draft'),
  'phone 原生壳输入框使用双向绑定（降低删除卡顿）');

// Web 垫片输入性能：插入按钮观察器必须防抖，AI 标识扫描不得每个 DOM 变更立即全树扫描
const AI_SHIM_MARK = 'const AI_DISCLOSURE_SHIM_JS: string = `';
function readAiDisclosureShim(source) {
  const start = source.indexOf(AI_SHIM_MARK);
  if (start < 0) return '';
  const from = start + AI_SHIM_MARK.length;
  let end = from;
  while (end < source.length) {
    if (source[end] === '\\') { end += 2; continue; }
    if (source[end] === '`') break;
    end += 1;
  }
  return end >= source.length ? '' : source.slice(from, end);
}
for (const mod of mods) {
  const web = read(`${mod}/src/main/ets/pages/WebApp.ets`);
  ok(!web.includes('new MutationObserver(function () { ensureButtons(); })')
    && web.includes('pending = setTimeout(function () { pending = 0; ensureButtons(); }, 200)'),
    `${mod} 拍照/扫描按钮观察器已防抖（避免输入删除触发全 DOM 查询）`);
  const aiShim = readAiDisclosureShim(web);
  ok(aiShim.length > 0
    && aiShim.includes('var MIN_GAP_MS = 150;')
    && aiShim.includes('var lastPlaceAt = 0;')
    && aiShim.includes('var wait = MIN_GAP_MS - (Date.now() - lastPlaceAt);')
    && aiShim.includes('if (wait < 0) { wait = 0; }')
    && aiShim.includes('pending = setTimeout(function () { pending = 0; tick(); }, wait);')
    && !aiShim.includes('pending = setTimeout(function () { pending = 0; tick(); }, 0);')
    && aiShim.includes('var TICK_MS = 1000;')
    && aiShim.includes('setInterval(schedule, TICK_MS)'),
    `${mod} AI 标识扫描已节流（AI_DISCLOSURE_SHIM_JS：150ms 最小间隔合并 + 1s 兜底，见 R22 观察器门禁）`);
}

// 闪控球回归：恢复最初版本（系统 floatingBall 模板，不拉起自绘 Ability）
for (const mod of ['entry', 'tablet', 'phone']) {
  const web = read(`${mod}/src/main/ets/pages/WebApp.ets`);
  ok(web.includes('FloatingBallService.startPolling(ctx, this.launchUrl);')
    && !web.includes("startPolling(ctx, this.launchUrl, 'FloatingBallAbility')"),
    `${mod} 使用系统闪控球模板（最初版本）`);
}

console.log(fail === 0 ? '\nRESULT: PASS —— 全部批次断言通过' : `\nRESULT: FAIL —— ${fail} 项失败`);
process.exit(fail === 0 ? 0 : 1);
