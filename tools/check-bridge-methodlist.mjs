#!/usr/bin/env node
/**
 * 门禁：javaScriptProxy 的 methodList 必须**覆盖**页面垫片实际调用的所有桥方法。
 *
 * 【为什么要守（2026-10-29 真机性能事故）】entry 模块的 methodList 漏了 `platformPcMode`
 * （phone 模块有、迁移遗漏）。后果：侧栏垫片的 300ms tick 每拍调 `b.platformPcMode()`，
 * ArkWeb 找不到代理对象就打一条 "native proxy object not found, name:__DSHM_BRIDGES__"，
 * 并伴随 5 行 OhGin 调度日志 —— 实测 node-output.log 全链（4 档）
 * 累计 **124,000+ 次报错、约 60% 的日志字节**（263 MiB 中约 150 MiB）都来自这一个遗漏；
 * 每秒一次的桥调用 + 文件写放大是"应用开久了打字顿挫"的直接贡献源之一。
 * 这种错**不报编译错、不崩**，只有性能与日志慢慢劣化 —— 必须静态钉住。
 *
 * 判据：从每个 WebApp.ets 里抽出
 *   ① methodList 里登记的方法名；
 *   ② bridges 对象里**定义**的方法名（'name': 形态）；
 *   ③ 垫片代码里实际**调用**的桥方法（b.<name>( / __DSHM_BRIDGES__.<name>(）。
 * 三者必须满足：③ ⊆ ①（调用的必须已登记），且 ① ⊆ ②（登记的必须有定义）。
 *
 * 【2026-10-29 追加：方案 A 失焦降频（docs/277 §4-A）】四个 300/500ms 轮询垫片必须
 * 挂 visibilitychange 节流（SIDEBAR 降频 1500ms 保自愈；其余三个 hidden 停摆）。
 * 没有它 ⇒ 后台每秒 200+ 次 DOM/桥操作白耗，正是"开久了顿挫"的温床。
 *
 * 对照臂（--self-test）：删掉 methodList 里一个名字 ⇒ 必须判红。
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FILES = {
  entry: 'entry/src/main/ets/pages/WebApp.ets',
  phone: 'phone/src/main/ets/pages/WebApp.ets',
};
const INPUT_OVERLAY_CONTRACT = 'dshcompat/src/main/ets/InputOverlayProxy.ets';
const INPUT_OVERLAY_SURFACE = 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets';
// R52-1：单一代理新增的 compatPush 方法清单与默认关开关定义在协调器里。
const COMPAT_SHADOW_COORDINATOR = 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets';
const FILE_ROW_PROTOCOL = 'entry/src/main/ets/desktop/DesktopFileRowActionProtocol.ets';
const COMPAT_PUSH_METHODS = ['compatPush'];
/*
 * 输入区浮层契约：前两项是原版 `conversation.input.overlay` 的插入桥，后两项是
 * `conversation.input.right` 的一次性动作桥（令牌 + 提交）。四项都是桌面壳专用，
 * 手机壳的旧 `__DSHM_BRIDGES__` 一条都不许沾。
 */
const INPUT_OVERLAY_METHODS = ['captureInputOverlay', 'insertInputOverlayText',
  'captureInputRightAction', 'submitInputRightAction', 'setInputRightPreedit'];

function judge(src) {
  const problems = [];
  const mlMatch = src.match(/methodList:\s*\[([^\]]*)\]/);
  if (mlMatch === null) {
    return ['找不到 methodList'];
  }
  const registered = new Set(Array.from(mlMatch[1].matchAll(/'([a-zA-Z]+)'/g), (m) => m[1]));
  const bridgeMatch = src.match(/private bridges: Record<string, Function> = \{([\s\S]*?)\n  \};/);
  if (bridgeMatch === null) {
    return ['找不到 this.bridges 聚合对象'];
  }
  /*
   * bridges 定义有两种形态（都会出现）：
   *   · 行首  'name': (id: string): string => …   （第一项，无逗号前缀）
   *   · 缩进  ,'name': (…                          （后续项，逗号前缀）
   * 正则必须两者都认，否则会把真实定义误报成"没有定义"。
   */
  const defined = new Set(Array.from(bridgeMatch[1].matchAll(/(?:^\s+|,)\s*'([a-zA-Z]+)':\s*\(/gm), (m) => m[1]));
  // 垫片调用：b.<name>( 或 __DSHM_BRIDGES__.<name>(
  const called = new Set(Array.from(src.matchAll(/\bb\.([a-zA-Z]+)\(/g), (m) => m[1]));
  for (const name of called) {
    if (!registered.has(name)) {
      problems.push(`垫片调用了 b.${name}() 但 methodList 未登记（原生侧无代理 ⇒ 每次调用打一条 not found）`);
    }
  }
  for (const name of registered) {
    if (!defined.has(name)) {
      problems.push(`methodList 登记了 '${name}' 但 bridges 对象里没有定义`);
    }
  }
  /*
   * 方案 A：四个轮询垫片必须挂失焦节流。
   * 判据形态：visibilitychange 监听 + 各自的停摆/降频变量。
   * （只判 entry：phone 模块同一批垫片尚未接方案 A，接上后再把 FILES.phone 纳入本段。）
   */
  const visListeners = (src.match(/document\.addEventListener\('visibilitychange'/g) || []).length;
  if (visListeners < 4) {
    problems.push(`失焦节流不完整：visibilitychange 监听只有 ${visListeners} 处（4 个轮询垫片应各 1 处）`);
  }
  if (!src.includes('TICK_BG_MS')) {
    problems.push('SIDEBAR 垫片缺 TICK_BG_MS（hidden 时 300ms→1500ms 降频）');
  }
  /*
   * 【2026-10-29 追加：桥未就位时必须退避（docs/291 §5.1）】
   * 垫片由 javaScriptOnDocumentStart 注入（早于页面脚本），桥由 `.javaScriptProxy`
   * 属性注册 —— 两者不保证同时就位。桥对象存在但方法还没挂上时，每拍调用一次
   * 都会让 ArkWeb 打一条 `native proxy object not found, name:__DSHM_BRIDGES__`
   * （真机实测持续 13 次/秒、占日志六成）。判据：applyHandheld 的"桥未就位"分支
   * 必须写退避时间（`bridgeRetryAt`），且退避变量在文件里真的有定义。
   */
  if (!src.includes('bridgeRetryAt')) {
    problems.push('桥探测缺退避（bridgeRetryAt）：桥未就位时会每拍调用一次并刷 ArkWeb 报错');
  }
  if (!/bridgeMiss\s*=\s*Math\.min\(bridgeMiss \+ 1/.test(src)) {
    problems.push('桥探测的退避不是指数递增（bridgeMiss = Math.min(bridgeMiss + 1, …)）');
  }
  if (!/bridgeMiss\s*=\s*0;\s*\n\s*bridgeRetryAt\s*=\s*0;/.test(src)) {
    problems.push('桥就位后没有清零退避（成功一次仍会卡在旧的重试时间）');
  }
  return problems;
}

/**
 * The composer overlay is a desktop-only, deliberately tiny synchronous API.
 * Keep the typed dshcompat contract, the entry JS proxy and its methodList in
 * lockstep; the phone shell must never inherit these methods by accident.
 */
function judgeInputOverlay(surfaceSrc, contract, entrySrc, phoneSrc, coordinatorSrc = '') {
  const problems = [];
  const interfaceMatch = contract.match(/export interface InputOverlayProxy\s*\{([\s\S]*?)\n\}/);
  const exportedMethods = contract.match(/export const INPUT_OVERLAY_PROXY_METHODS: string\[\] = \[([\s\S]*?)\];/);
  if (interfaceMatch === null || exportedMethods === null) {
    return ['dshcompat 缺少显式 InputOverlayProxy 接口或方法白名单'];
  }
  const typed = Array.from(interfaceMatch[1].matchAll(/^\s*([a-zA-Z]+)\s*\(/gm), (m) => m[1]);
  const allowlisted = Array.from(exportedMethods[1].matchAll(/'([a-zA-Z]+)'/g), (m) => m[1]);
  if (typed.join(',') !== INPUT_OVERLAY_METHODS.join(',')) {
    problems.push(`InputOverlayProxy 必须且只能声明 ${INPUT_OVERLAY_METHODS.join(', ')}`);
  }
  if (!/captureInputOverlay\s*\(\s*\)\s*:\s*string\s*;/.test(interfaceMatch[1]) ||
      !/insertInputOverlayText\s*\(\s*snapshot:\s*string,\s*text:\s*string\s*\)\s*:\s*boolean\s*;/.test(interfaceMatch[1])) {
    problems.push('InputOverlayProxy 的两项签名必须与 capture string / insert(snapshot, text): boolean 契约一致');
  }
  if (!/captureInputRightAction\s*\(\s*\)\s*:\s*string\s*;/.test(interfaceMatch[1]) ||
      !/submitInputRightAction\s*\(\s*snapshot:\s*string,\s*text:\s*string(,\s*payloadJson\??:\s*string)?\s*\)\s*:\s*boolean\s*;/.test(interfaceMatch[1])) {
    problems.push('输入区右侧动作必须为 captureInputRightAction(): string / submitInputRightAction(snapshot, text, payloadJson?): boolean');
  }
  if (allowlisted.join(',') !== INPUT_OVERLAY_METHODS.join(',')) {
    problems.push(`INPUT_OVERLAY_PROXY_METHODS 必须且只能登记 ${INPUT_OVERLAY_METHODS.join(', ')}`);
  }
  const bridgeField = /private readonly inputOverlayBridge:\s*DesktopNativePluginInputOverlayBridge\s*=\s*new DesktopNativePluginInputOverlayBridge\(\)/.test(surfaceSrc);
  const bridgeClass = surfaceSrc.match(/class DesktopNativePluginInputOverlayBridge implements InputOverlayProxy\s*\{([\s\S]*?)\n\}/);
  if (!bridgeField || bridgeClass === null) {
    problems.push('DesktopNativePluginSurface 必须以 InputOverlayProxy 类型保存单独桥对象');
  } else {
    const bridgeBody = bridgeClass[1];
    const methodsInSurface = Array.from(bridgeBody.matchAll(
      /^\s*(captureInputOverlay|insertInputOverlayText|captureInputRightAction|submitInputRightAction|setInputRightPreedit)\s*\(/gm), (m) => m[1]);
    if (methodsInSurface.join(',') !== INPUT_OVERLAY_METHODS.join(',')) {
      problems.push('overlay bridge 必须且只能暴露契约里的四个方法');
    }
    if (!/captureInputOverlay\(\)\s*:\s*string\s*\{/.test(bridgeBody)) {
      problems.push('captureInputOverlay 签名必须为 (): string');
    }
    if (!/insertInputOverlayText\(snapshot:\s*string,\s*text:\s*string\)\s*:\s*boolean\s*\{/.test(bridgeBody)) {
      problems.push('insertInputOverlayText 签名必须为 (snapshot: string, text: string): boolean');
    }
    if (!/captureInputRightAction\(\)\s*:\s*string\s*\{/.test(bridgeBody)) {
      problems.push('captureInputRightAction 签名必须为 (): string');
    }
    if (!/submitInputRightAction\(snapshot:\s*string,\s*text:\s*string(,\s*payloadJson\??:\s*string)?\)\s*:\s*boolean\s*\{/.test(bridgeBody)) {
      problems.push('submitInputRightAction 签名必须为 (snapshot: string, text: string, payloadJson?: string): boolean');
    }
    /*
     * R52-1：同一桥对象只允许在契约四项之外新增 compatPush（默认关不进 methodList，
     * 仅开关 true + settings 模式注入）；任何其它方法名都不得混入代理对象。
     */
    const publicMethods = Array.from(bridgeBody.matchAll(/^  ([a-zA-Z][a-zA-Z0-9]*)\(/gm), (m) => m[1]);
    const expectedBridgeMethods = ['bind', ...INPUT_OVERLAY_METHODS, 'bindCompatPush', ...COMPAT_PUSH_METHODS];
    if (publicMethods.join(',') !== expectedBridgeMethods.join(',')) {
      problems.push(`overlay bridge 公开方法必须且只能按序为 ${expectedBridgeMethods.join(', ')}`);
    }
    if (!/^  compatPush\(json:\s*string\):\s*void\s*\{/m.test(bridgeBody)) {
      problems.push('compatPush 必须定义在同一 inputOverlayBridge 上且签名为 (json: string): void');
    }
  }
  const proxyBlocks = Array.from(surfaceSrc.matchAll(/\.javaScriptProxy\s*\(\s*\{([\s\S]*?)\}\s*\)/g), (m) => m[1]);
  const proxyBlock = proxyBlocks.find((body) => /name:\s*'__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__'/.test(body));
  if (proxyBlocks.length !== 1 || proxyBlock === undefined) {
    problems.push('overlay 必须且只能注册一份 __DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__ javaScriptProxy（代理保持单一）');
  } else {
    /*
     * R265：同一单一 javaScriptProxy 的 methodList 显式委托给 surfaceProxyMethods()：
     *   · 旧 input-overlay mode 恒为 INPUT_OVERLAY_PROXY_METHODS（契约五项）；
     *   · 旧 settings mode 仍走 settingsCompatProxyMethods()（默认关空表；仅开关 true + settings 注入 compatPush）；
     *   · 新 file-row 仅在 conversation-node + nativeFileRowHost === true 时显式授权 compatPush；
     *   · 其它 mode 保持 []；字面锚点钉死 methodList 委托，不允许内联任意数组兜底。
     */
    const methodListMatch = proxyBlock.match(
      /methodList:\s*this\.surfaceProxyMethods\(\)(?=\s*,\s*controller:)/);
    if (methodListMatch === null) {
      problems.push('overlay JSProxy methodList 必须且只能为 this.surfaceProxyMethods()（单一代理显式授权清单）');
    }
    const surfaceProxyMethodsMatch = surfaceSrc.match(
      /private surfaceProxyMethods\(\):\s*string\[\]\s*\{([\s\S]*?)\n  \}/);
    if (surfaceProxyMethodsMatch === null) {
      problems.push('DesktopNativePluginSurface 缺少 surfaceProxyMethods()');
    } else {
      const body = surfaceProxyMethodsMatch[1].replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();
      const expectedBody = 'if (this.inputOverlayMode()) { return INPUT_OVERLAY_PROXY_METHODS; } ' +
        'if (this.fileRowHostEnabled()) { return DESKTOP_COMPAT_PUSH_METHODS; } ' +
        'return this.settingsCompatProxyMethods?.() ?? [];';
      if (body !== expectedBody) {
        problems.push('surfaceProxyMethods() 必须且只能按序为：旧 overlay 契约清单、显式 file-row opt-in 清单、旧 settingsCompatProxyMethods() 兜底');
      }
    }
    const fileRowHostMatch = surfaceSrc.match(
      /private fileRowHostEnabled\(\):\s*boolean\s*\{([\s\S]*?)\n  \}/);
    if (fileRowHostMatch === null) {
      problems.push('DesktopNativePluginSurface 缺少 fileRowHostEnabled()');
    } else {
      const body = fileRowHostMatch[1].replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();
      const expectedBody = 'return this.nativeFileRowHost === true && ' +
        'desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE;';
      if (body !== expectedBody) {
        problems.push('fileRowHostEnabled() 必须且只能是：nativeFileRowHost === true 且 mode 为 conversation-node');
      }
    }
    if (!/@Prop\s+@Watch\('nativeFileRowHostChanged'\)\s+nativeFileRowHost:\s*boolean\s*=\s*false;/.test(surfaceSrc)) {
      problems.push('nativeFileRowHost 必须为默认 false 的显式 @Prop opt-in（@Watch 重载）');
    }
    /*
     * R265 真机修复：file-row 出站就绪只认同一已校验文档 / 会话在当前 documentEpoch 的
     * 独立 ready latch，不借用 conversation-node 正文 bodyReady；latch 后立即消费 pending。
     */
    const fileRowOutboundMatch = surfaceSrc.match(
      /private fileRowOutboundGateOk\(\):\s*boolean\s*\{([\s\S]*?)\n  \}/);
    if (fileRowOutboundMatch === null) {
      problems.push('DesktopNativePluginSurface 缺少 fileRowOutboundGateOk()');
    } else {
      const body = fileRowOutboundMatch[1].replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();
      const expectedBody = 'if (!this.fileRowDocumentGateOk()) { return false; } ' +
        'if (this.fileRowReadyEpoch !== this.documentEpoch) { return false; } ' +
        'return this.current(this.revision, this.documentEpoch);';
      if (body !== expectedBody) {
        problems.push('fileRowOutboundGateOk() 必须且只能要求：同一已校验文档 / 会话闸门、当前 documentEpoch 的独立 fileRowReadyEpoch latch、当前代次；不得依赖正文 bodyReady');
      }
    }
    const fileRowReadyOnceMatch = surfaceSrc.match(
      /private reportFileRowReadyOnce\(rawReady:\s*string\):\s*void\s*\{([\s\S]*?)\n  \}/);
    if (fileRowReadyOnceMatch === null) {
      problems.push('DesktopNativePluginSurface 缺少 reportFileRowReadyOnce()');
    } else {
      const body = fileRowReadyOnceMatch[1];
      const latchAt = body.indexOf('this.fileRowReadyEpoch = this.documentEpoch;');
      const flushAt = body.indexOf('this.flushFileRowPending?.();');
      if (latchAt < 0 || flushAt < 0 || flushAt < latchAt) {
        problems.push('reportFileRowReadyOnce() 在 file-row ready latch 后必须立即调用 flushFileRowPending() 消费暂存请求');
      }
    }
    const compatMethodsMatch = surfaceSrc.match(/private settingsCompatProxyMethods\(\):\s*string\[\]\s*\{([\s\S]*?)\n  \}/);
    if (compatMethodsMatch === null) {
      problems.push('DesktopNativePluginSurface 缺少 settingsCompatProxyMethods()');
    } else {
      const body = compatMethodsMatch[1].replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();
      const expectedBody = 'if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return []; } ' +
        'if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return []; } return DESKTOP_COMPAT_PUSH_METHODS;';
      if (body !== expectedBody) {
        problems.push('settingsCompatProxyMethods() 必须且只能是：开关关闭返回 []、非 settings 模式返回 []、settings 返回 DESKTOP_COMPAT_PUSH_METHODS');
      }
    }
    if (!/import\s*\{[^}]*DESKTOP_COMPAT_PUSH_METHODS[^}]*\}\s*from\s*'\.\/DesktopCompatRuntimeCoordinator'/.test(surfaceSrc) ||
        !/import\s*\{[^}]*DESKTOP_COMPAT_SHADOW_ENABLED[^}]*\}\s*from\s*'\.\/DesktopCompatRuntimeCoordinator'/.test(surfaceSrc)) {
      problems.push('DesktopNativePluginSurface 必须从 DesktopCompatRuntimeCoordinator 引入 DESKTOP_COMPAT_PUSH_METHODS 与 DESKTOP_COMPAT_SHADOW_ENABLED');
    }
    const pushMethodsMatch = coordinatorSrc.match(/export const DESKTOP_COMPAT_PUSH_METHODS:\s*string\[\]\s*=\s*\[([^\]]*)\];/);
    const pushMethods = pushMethodsMatch === null ? [] :
      Array.from(pushMethodsMatch[1].matchAll(/'([a-zA-Z]+)'/g), (m) => m[1]);
    if (pushMethods.join(',') !== COMPAT_PUSH_METHODS.join(',')) {
      problems.push(`DESKTOP_COMPAT_PUSH_METHODS 必须且只能是 ${COMPAT_PUSH_METHODS.join(', ')}`);
    }
    if (!/export const DESKTOP_COMPAT_PUSH_METHOD:\s*string\s*=\s*'compatPush';/.test(coordinatorSrc)) {
      problems.push("DESKTOP_COMPAT_PUSH_METHOD 必须为 'compatPush'");
    }
    if (!/export const DESKTOP_COMPAT_SHADOW_ENABLED:\s*boolean\s*=\s*true;/.test(coordinatorSrc) ||
        /DESKTOP_COMPAT_SHADOW_ENABLED\s*(?::\s*boolean)?\s*=\s*false\s*;/.test(coordinatorSrc + surfaceSrc)) {
      problems.push('DESKTOP_COMPAT_SHADOW_ENABLED 必须默认 true（R53-4）且不得存在置假赋值');
    }
  }
  if (!/import\s*\{[^}]*INPUT_OVERLAY_PROXY_METHODS[^}]*\}\s*from\s*'dshcompat'/.test(surfaceSrc)) {
    problems.push('DesktopNativePluginSurface 必须从 dshcompat 引入输入浮层方法白名单');
  }
  if (!/export const DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY:\s*string\s*=\s*'input-overlay'/.test(surfaceSrc) ||
      !/private inputOverlayMode\(\): boolean\s*\{\s*return desktopNativePluginSurfaceMode\(this\.mode\) === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY;/.test(surfaceSrc)) {
    problems.push('overlay proxy 必须由 desktop native plugin 的 input-overlay 模式明确启用');
  }
  for (const [mod, src] of [['entry', entrySrc], ['phone', phoneSrc]]) {
    for (const name of INPUT_OVERLAY_METHODS) {
      const ml = src.match(/methodList:\s*\[([^\]]*)\]/);
      if (ml && ml[1].includes(`'${name}'`)) problems.push(`[${mod}] 旧 __DSHM_BRIDGES__ 不得登记 ${name}`);
    }
  }
  return problems;
}

/**
 * R265 file-row overlay 传输门禁：
 *   · 协议只把 event:'overlay' 作为显式白名单事件，要求 requestId 与三个布尔状态；
 *   · Native 在发往 JS 前记录当前已核验 invoke 的 lease/request，只接纳匹配当前 lease 与
 *     当前 invoke request 的 overlay push；
 *   · 已收到权威 overlay push 后，旧 snapshot 不得再覆盖 modal；取消 / 新 lease / 换页 /
 *     卸载清空 lease / invoke / overlay 跟踪与 Modal。
 */
function judgeFileRowOverlay(surfaceSrc, protocolSrc) {
  const problems = [];
  const compact = (text) => text.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();
  const methodBody = (src, signature) => {
    const match = src.match(new RegExp(signature + '\\s*\\{([\\s\\S]*?)\\n  \\}'));
    return match === null ? '' : match[1];
  };
  const protocolFlat = compact(protocolSrc);
  if (!/eventRaw !== 'ready' && eventRaw !== 'rows' && eventRaw !== 'result' && eventRaw !== 'overlay'/.test(protocolFlat)) {
    problems.push("file-row 协议必须只把 overlay 加入 ready / rows / result 之外的显式事件白名单");
  }
  if (!/if \(event === 'overlay' && requestId\.length === 0\) \{ return fileRowEnvelopeReject\('overlay-missing-request-id'\); \}/.test(protocolFlat)) {
    problems.push('file-row overlay 协议必须要求非空 requestId，避免串到其他调用');
  }
  for (const field of ['overlayVisible', 'overlayInteractive', 'overlayCloseRequested']) {
    if (!protocolFlat.includes(`getBoolean(parsed, '${field}')`)) {
      problems.push(`file-row overlay 协议必须严格校验 ${field} 为布尔字段`);
    }
  }
  for (const field of ['overlayVisible', 'overlayInteractive', 'overlayCloseRequested']) {
    if (!protocolSrc.includes(`,"${field}":`)) {
      problems.push(`file-row overlay 协议重建规范 JSON 必须包含白名单字段 ${field}`);
    }
  }

  const invoke = compact(methodBody(surfaceSrc, 'private dispatchFileRowInvoke\\(raw:\\s*string\\):\\s*void'));
  const invokeGuard = 'if (this.fileRowLeaseId.length === 0 || check.leaseId !== this.fileRowLeaseId) { return; }';
  const invokeGuardAt = invoke.indexOf(invokeGuard);
  const invokeLeaseAt = invoke.indexOf('this.fileRowInvokeLeaseId = check.leaseId;');
  const invokeRequestAt = invoke.indexOf('this.fileRowInvokeRequestId = check.requestId;');
  const invokeEpochAt = invoke.indexOf('this.fileRowInvokeEpoch = this.documentEpoch;');
  const invokeRunAt = invoke.indexOf("this.runFileRowBridgeScript('fileRowInvoke', check.raw);");
  if (invokeGuardAt < 0 || invokeLeaseAt < 0 || invokeRequestAt < 0 || invokeEpochAt < 0 || invokeRunAt < 0 ||
      invokeGuardAt > invokeLeaseAt || invokeLeaseAt > invokeRunAt || invokeRequestAt > invokeRunAt ||
      invokeEpochAt > invokeRunAt) {
    problems.push('dispatchFileRowInvoke() 必须只对当前已校验 lease 发起，并在发往 JS 前记录已核验 leaseId / requestId / documentEpoch');
  }

  const accept = compact(methodBody(surfaceSrc,
    'private acceptFileRowOverlayEvent\\(check:\\s*DesktopFileRowEnvelopeCheck\\):\\s*void'));
  const acceptRequired = [
    'if (!this.fileRowDocumentGateOk()) { return; }',
    'if (this.fileRowInvokeEpoch !== this.documentEpoch) { return; }',
    'if (check.leaseId.length === 0 || check.requestId.length === 0) { return; }',
    'if (this.fileRowLeaseId.length === 0 || check.leaseId !== this.fileRowLeaseId) { return; }',
    'if (check.leaseId !== this.fileRowInvokeLeaseId || check.requestId !== this.fileRowInvokeRequestId) { return; }',
    'this.fileRowOverlayEventSeen = true;',
    'this.reportFileRowModalState(check.overlayVisible, check.overlayInteractive, check.overlayCloseRequested);'
  ];
  for (const snippet of acceptRequired) {
    if (!accept.includes(snippet)) {
      problems.push('acceptFileRowOverlayEvent() 必须同时校验文档闸门、当前 lease 与当前 invoke 同一 request，并即时上报 modal 状态');
      break;
    }
  }

  const fallback = compact(methodBody(surfaceSrc, 'private fileRowSnapshotModalFallbackOk\\(\\):\\s*boolean'));
  const fallbackRequired = [
    'if (!this.fileRowDocumentGateOk()) { return false; }',
    'if (this.fileRowInvokeEpoch !== this.documentEpoch) { return false; }',
    'if (this.fileRowOverlayEventSeen) { return false; }',
    'this.fileRowLeaseId.length === 0',
    'this.fileRowInvokeLeaseId.length === 0',
    'this.fileRowInvokeRequestId.length === 0',
    'return this.fileRowLeaseId === this.fileRowInvokeLeaseId;'
  ];
  for (const snippet of fallbackRequired) {
    if (!fallback.includes(snippet)) {
      problems.push('fileRowSnapshotModalFallbackOk() 必须只在当前已核验 invoke 且尚未收到权威 overlay push 时允许旧 snapshot fallback');
      break;
    }
  }
  const snapshotCall = compact(surfaceSrc).includes(
    'if (this.fileRowSnapshotModalFallbackOk?.() === true) { ' +
    'this.reportFileRowModalState?.(snapshot.overlayVisible, snapshot.overlayInteractive, snapshot.overlayCloseRequested); }');
  if (!snapshotCall) {
    problems.push('conversation-node snapshot 消费必须经 fileRowSnapshotModalFallbackOk() 守卫后才上报 modal');
  }

  const reset = compact(methodBody(surfaceSrc, 'private resetFileRowInvocationState\\(reportModal:\\s*boolean\\):\\s*void'));
  for (const snippet of [
    "this.fileRowLeaseId = '';", "this.fileRowInvokeLeaseId = '';", "this.fileRowInvokeRequestId = '';",
    'this.fileRowInvokeEpoch = -1;', 'this.fileRowOverlayEventSeen = false;',
    'this.fileRowModalVisible = false;', 'this.fileRowModalInteractive = false;'
  ]) {
    if (!reset.includes(snippet)) {
      problems.push('resetFileRowInvocationState() 必须清空 lease / invoke / overlay 跟踪并归零 Modal');
      break;
    }
  }
  const clearDoc = compact(methodBody(surfaceSrc, 'private clearFileRowForDocumentChange\\(reportModal:\\s*boolean\\):\\s*void'));
  if (!clearDoc.includes('this.resetFileRowInvocationState(reportModal);')) {
    problems.push('clearFileRowForDocumentChange() 必须清空 lease / invoke / overlay 跟踪与 Modal');
  }
  const requestDispatch = compact(methodBody(surfaceSrc, 'private dispatchFileRowRequest\\(raw:\\s*string\\):\\s*void'));
  if ((requestDispatch.split('this.resetFileRowInvocationState?.(true);').length - 1) < 2 ||
      !requestDispatch.includes('this.fileRowLeaseId = check.leaseId;')) {
    problems.push('dispatchFileRowRequest() 新 lease 与匹配的 cancel 必须清空旧 invoke 跟踪与 Modal');
  }
  const compat = compact(methodBody(surfaceSrc, 'private fileRowCompatPushFromProxy\\(raw:\\s*string\\):\\s*void'));
  if (!compat.includes("if (check.event === 'overlay') { this.acceptFileRowOverlayEvent(check); return; }")) {
    problems.push("fileRowCompatPushFromProxy() 必须把 overlay 事件交给 acceptFileRowOverlayEvent() 消费");
  }
  // R265：无正文但独立 Modal 可见可点 / 纯 toast 仅可见穿透（仅 file-row opt-in）。
  if (!/@State\s+private\s+fileRowModalVisible:\s*boolean\s*=\s*false;/.test(surfaceSrc) ||
      !/@State\s+private\s+fileRowModalInteractive:\s*boolean\s*=\s*false;/.test(surfaceSrc)) {
    problems.push('fileRowModalVisible / fileRowModalInteractive 必须为 @State，verified overlay 才能更新 ArkWeb 属性而不重建 WebView');
  }
  const modalTrusted = compact(methodBody(surfaceSrc, 'private fileRowModalTrusted\\(\\):\\s*boolean'));
  for (const snippet of [
    'if (this.fileRowDocumentGateOk() !== true) { return false; }',
    'if (this.fileRowInvokeEpoch !== this.documentEpoch) { return false; }',
    'if (this.fileRowLeaseId.length === 0 || this.fileRowLeaseId !== this.fileRowInvokeLeaseId) { return false; }',
    'return this.fileRowInvokeRequestId.length > 0;'
  ]) {
    if (!modalTrusted.includes(snippet)) {
      problems.push('fileRowModalTrusted() 必须绑定同一已校验文档 / 会话 / opt-in、当前 invoke 代次与当前 lease');
      break;
    }
  }
  const modalVisibleHelper = compact(methodBody(surfaceSrc, 'private fileRowWebModalVisible\\(\\):\\s*boolean'));
  if (!modalVisibleHelper.includes('return this.fileRowModalVisible === true && this.fileRowModalTrusted();')) {
    problems.push('fileRowWebModalVisible() 必须只绑定可信 fileRowModalVisible');
  }
  const modalInteractiveHelper = compact(methodBody(surfaceSrc, 'private fileRowWebModalInteractive\\(\\):\\s*boolean'));
  if (!modalInteractiveHelper.includes(
    'return this.fileRowWebModalVisible() && this.fileRowModalInteractive === true && !this.hiddenProbeSurface;')) {
    problems.push('fileRowWebModalInteractive() 必须绑定 visible && interactive && !hiddenProbeSurface');
  }
  const webOpacity = compact(methodBody(surfaceSrc, 'private webOpacity\\(\\):\\s*number'));
  if (!webOpacity.includes('if (this.fileRowHostEnabled?.() === true) { return this.fileRowWebModalVisible() ? 1 : 0; }')) {
    problems.push('file-row opt-in 的 webOpacity 必须只绑定可信 fileRowModalVisible，不得依赖正文 bodyReady');
  }
  const webHit = compact(methodBody(surfaceSrc, 'private webHitTest\\(\\):\\s*HitTestMode'));
  if (!webHit.includes('if (this.fileRowHostEnabled?.() === true) { ' +
    'return this.fileRowWebModalInteractive() ? HitTestMode.Default : HitTestMode.None; }')) {
    problems.push('file-row opt-in 的 webHitTest 必须绑定 visible && interactive && !hiddenProbeSurface，纯 toast 仍穿透');
  }
  for (const [label, signature] of [
    ['webAccessible', 'private webAccessible\\(\\):\\s*boolean'],
    ['webFocusable', 'private webFocusable\\(\\):\\s*boolean'],
  ]) {
    const body = compact(methodBody(surfaceSrc, signature));
    if (!body.includes('if (this.fileRowHostEnabled?.() === true) { return this.fileRowWebModalInteractive(); }')) {
      problems.push(`file-row opt-in 的 ${label} 必须绑定 visible && interactive && !hiddenProbeSurface`);
    }
  }
  const statusOverlay = compact(methodBody(surfaceSrc, 'private statusOverlay\\(\\)'));
  if (!statusOverlay.includes('!(this.fileRowHostEnabled?.() === true && this.fileRowWebModalVisible())')) {
    problems.push('file-row opt-in 的独立 Modal 可见时不得被普通空态 / 加载 / 失败状态卡遮挡');
  }
  return problems;
}

const selfTest = process.argv.includes('--self-test');
const srcs = {};
const problems = [];
const inputOverlayContract = readFileSync(join(ROOT, INPUT_OVERLAY_CONTRACT), 'utf8');
const inputOverlaySurface = readFileSync(join(ROOT, INPUT_OVERLAY_SURFACE), 'utf8');
const inputOverlayCoordinator = readFileSync(join(ROOT, COMPAT_SHADOW_COORDINATOR), 'utf8');
const fileRowProtocol = readFileSync(join(ROOT, FILE_ROW_PROTOCOL), 'utf8');
/*
 * 【2026-11-16 追加：生成清单比对】methodList 与 bridges 是两份人工清单，
 * 漂移方向有两个（漏登记 / 多定义）。定义侧已由 gen-bridge-methods.mjs 生成清单，
 * 这里调用它的 --check：过期或不一致 ⇒ 判红。只读检查，不写文件。
 */
if (!selfTest) {
  const generated = spawnSync(process.execPath, [join(ROOT, 'tools/gen-bridge-methods.mjs'), '--check'], {
    cwd: ROOT, encoding: 'utf8',
  });
  if (generated.status !== 0) {
    problems.push(`方法表生成清单不一致：${String(generated.stderr || generated.stdout || '').trim()}`);
  }
}
for (const [mod, rel] of Object.entries(FILES)) {
  const text = readFileSync(join(ROOT, rel), 'utf8');
  srcs[mod] = text;
  for (const p of judge(text)) {
    problems.push(`[${mod}] ${p}`);
  }
}
problems.push(...judgeInputOverlay(inputOverlaySurface, inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator));
problems.push(...judgeFileRowOverlay(inputOverlaySurface, fileRowProtocol));

if (!selfTest) {
  if (problems.length > 0) {
    console.error(`❌ 桥方法登记不完整（${problems.length} 处）：`);
    for (const p of problems) console.error(`   · ${p}`);
    process.exit(1);
  }
  console.log('✅ 通过：methodList 覆盖垫片全部桥调用，且登记项都有定义（entry + phone）。');
  process.exit(0);
}

/* 自检：删掉 entry 的 platformPcMode 必须判红 */
let ok = true;
console.log('--self-test：变异体必须判红 --');
const baseline = judge(srcs.entry).concat(
  judgeInputOverlay(inputOverlaySurface, inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator),
  judgeFileRowOverlay(inputOverlaySurface, fileRowProtocol));
console.log(`  基线：${baseline.length} 处问题（应为 0）`);
if (baseline.length !== 0) { ok = false; }
for (const [label, mutated] of [
  ['删掉 methodList 的 platformPcMode', srcs.entry.replace(/(methodList:\s*\[[^\]]*)'platformPcMode',/, '$1')],
  ['删掉桥探测退避（每拍硬打桥）', srcs.entry.replace(/bridgeMiss = Math\.min\(bridgeMiss \+ 1, 4\);\s*\n\s*bridgeRetryAt = now \+ Math\.pow\(2, bridgeMiss\) \* 500;/g, '')],
  ['删掉 phone 云同步桥定义但保留 methodList', srcs.phone.replace(/\s*,'cloudSyncState': \(\): string => this\.cloudSyncStateJson\(\)/, '').replace(/\s*,'cloudSyncAction': \(action: string\): string => this\.cloudSyncAction\(action\)/, '')],
]) {
  const judged = judge(mutated);
  const red = judged.length > 0;
  console.log(`  ${red ? '✅' : '❌'} ${label} ⇒ ${red ? `判红（${judged.length} 处）` : '未判红（门禁没牙）'}`);
  if (!red) { ok = false; }
}
for (const [label, mutatedSurface, mutatedContract, mutatedEntry, mutatedPhone, mutatedCoordinator] of [
  ['删掉 overlay proxy capture 方法', inputOverlaySurface.replace(/^\s*captureInputOverlay\(\): string \{[\s\S]*?^\s*\}\n/m, ''), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['改坏 overlay insert 参数类型', inputOverlaySurface.replace('insertInputOverlayText(snapshot: string, text: string): boolean {', 'insertInputOverlayText(snapshot: string, text: number): boolean {'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['把新 API 并入旧 DSHM_BRIDGES methodList', inputOverlaySurface, inputOverlayContract, srcs.entry.replace(/methodList:\s*\[([^\]]*)\]/, (whole, list) => whole.replace(list, `${list}, 'captureInputOverlay'`)), srcs.phone, inputOverlayCoordinator],
  ['向 dshcompat 加入泛化方法', inputOverlaySurface, inputOverlayContract.replace('  captureInputOverlay(): string;', '  genericCall(name: string): string;\n  captureInputOverlay(): string;'), srcs.entry, srcs.phone, inputOverlayCoordinator],
  // 右槽提交桥被改名（契约还在、实现没了）⇒ 桥方法表与实现层脱节，必须判红。
  ['删掉 overlay bridge 的右槽提交方法', inputOverlaySurface.replace(
    'submitInputRightAction(snapshot: string, text: string, payloadJson?: string): boolean {',
    'submitRightAction(snapshot: string, text: string): boolean {'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  // 右槽提交桥载荷参数类型被改坏 ⇒ 签名契约不一致，必须判红。
  ['改坏右槽提交载荷参数类型', inputOverlaySurface.replace(
    'submitInputRightAction(snapshot: string, text: string, payloadJson?: string): boolean {',
    'submitInputRightAction(snapshot: string, text: number): boolean {'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  // R52-1：compatPush 单一代理接线必须按真实实现钉死（默认关 / 仅设置模式 / 仅 compatPush）。
  ['methodList 非 overlay 分支退回空表（丢 compatPush）', inputOverlaySurface.replace(
    'this.settingsCompatProxyMethods?.() ?? []', '[]'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['methodList 非 overlay 分支绕过 settingsCompatProxyMethods', inputOverlaySurface.replace(
    'this.settingsCompatProxyMethods?.() ?? []', 'DESKTOP_COMPAT_PUSH_METHODS'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['旧 settings 模式不再走 settingsCompatProxyMethods 兜底', inputOverlaySurface.replace(
    'return this.settingsCompatProxyMethods?.() ?? [];', 'return [];'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['file-row 授权分支混入额外方法', inputOverlaySurface.replace(
    'if (this.fileRowHostEnabled()) { return DESKTOP_COMPAT_PUSH_METHODS; }',
    "if (this.fileRowHostEnabled()) { return [...DESKTOP_COMPAT_PUSH_METHODS, 'extraBridge']; }"),
    inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['file-row 授权绕过显式 opt-in', inputOverlaySurface.replace(
    'return this.nativeFileRowHost === true &&',
    'return true &&'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['file-row 出站就绪退回正文 bodyReady', inputOverlaySurface.replace(
    'if (this.fileRowReadyEpoch !== this.documentEpoch) { return false; }',
    'if (!this.bodyReady) { return false; }'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['file-row 出站不要求独立 ready latch', inputOverlaySurface.replace(
    'if (this.fileRowReadyEpoch !== this.documentEpoch) { return false; }',
    ''), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['file-row ready latch 后不消费 pending', inputOverlaySurface.replace(
    '    // ready latch 后立即消费暂存请求；不依赖正文快照 ready / bodyReady，也不新增轮询。\n    this.flushFileRowPending?.();',
    ''), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['旧原始三元式 methodList 绕过显式授权清单', inputOverlaySurface.replace(
    'methodList: this.surfaceProxyMethods()',
    'methodList: this.inputOverlayMode() ? INPUT_OVERLAY_PROXY_METHODS : (this.settingsCompatProxyMethods?.() ?? [])'),
    inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['新增第二份 javaScriptProxy 代理', inputOverlaySurface +
    "\n.javaScriptProxy({ object: this.inputOverlayBridge, name: '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_2__', methodList: [], controller: this.controller })",
    inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['compatPush 清单混入额外方法', inputOverlaySurface, inputOverlayContract, srcs.entry, srcs.phone,
    inputOverlayCoordinator.replace("DESKTOP_COMPAT_PUSH_METHODS: string[] = ['compatPush'];", "DESKTOP_COMPAT_PUSH_METHODS: string[] = ['compatPush', 'extraBridge'];")],
  ['compatPush 方法清单为空', inputOverlaySurface, inputOverlayContract, srcs.entry, srcs.phone,
    inputOverlayCoordinator.replace("DESKTOP_COMPAT_PUSH_METHODS: string[] = ['compatPush'];", 'DESKTOP_COMPAT_PUSH_METHODS: string[] = [];')],
  ['取消 compatPush 默认关守卫', inputOverlaySurface.replace(
    '  private settingsCompatProxyMethods(): string[] {\n    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return []; }\n',
    '  private settingsCompatProxyMethods(): string[] {\n'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['compatPush 改为所有模式注入', inputOverlaySurface.replace(
    '    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return []; }\n    return DESKTOP_COMPAT_PUSH_METHODS;',
    '    return DESKTOP_COMPAT_PUSH_METHODS;'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['特征开关默认改 false', inputOverlaySurface, inputOverlayContract, srcs.entry, srcs.phone,
    inputOverlayCoordinator.replace('DESKTOP_COMPAT_SHADOW_ENABLED: boolean = true;', 'DESKTOP_COMPAT_SHADOW_ENABLED: boolean = false;')],
  ['overlay 分支混入 compatPush', inputOverlaySurface.replace(
    'if (this.inputOverlayMode()) { return INPUT_OVERLAY_PROXY_METHODS; }',
    "if (this.inputOverlayMode()) { return [...INPUT_OVERLAY_PROXY_METHODS, 'compatPush']; }"),
    inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['删掉 bridge.compatPush 方法', inputOverlaySurface.replace(
    'compatPush(json: string): void {', 'compatPushDisabled(json: string): void {'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['bridge 混入第二条代理方法', inputOverlaySurface.replace(
    '  bindCompatPush(handler: (raw: string) => void): void {',
    '  extraBridge(json: string): void {}\n\n  bindCompatPush(handler: (raw: string) => void): void {'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
]) {
  const judged = judgeInputOverlay(mutatedSurface, mutatedContract, mutatedEntry, mutatedPhone, mutatedCoordinator);
  const red = judged.length > 0;
  console.log(`  ${red ? '✅' : '❌'} ${label} ⇒ ${red ? `判红（${judged.length} 处）` : '未判红（门禁没牙）'}`);
  if (!red) { ok = false; }
}
for (const [label, mutatedSurface, mutatedProtocol] of [
  ['file-row invoke 未在发往 JS 前记录 request', inputOverlaySurface.replace(
    '    this.fileRowInvokeRequestId = check.requestId;\n', ''), fileRowProtocol],
  ['file-row invoke 未校验当前已核验 lease', inputOverlaySurface.replace(
    '    if (this.fileRowLeaseId.length === 0 || check.leaseId !== this.fileRowLeaseId) { return; }\n', ''),
    fileRowProtocol],
  ['file-row overlay 未绑定当前 invoke request', inputOverlaySurface.replace(
    '    if (check.leaseId !== this.fileRowInvokeLeaseId || check.requestId !== this.fileRowInvokeRequestId) { return; }\n', ''),
    fileRowProtocol],
  ['file-row overlay 未校验当前文档代次', inputOverlaySurface.replace(
    '    if (this.fileRowInvokeEpoch !== this.documentEpoch) { return; }\n', ''), fileRowProtocol],
  ['file-row snapshot fallback 可被过期状态覆盖', inputOverlaySurface.replace(
    '    if (this.fileRowOverlayEventSeen) { return false; }\n', ''), fileRowProtocol],
  ['取消/新 lease 不清空 invoke 跟踪', inputOverlaySurface.replace(
    "    this.fileRowInvokeLeaseId = '';\n    this.fileRowInvokeRequestId = '';\n", ''), fileRowProtocol],
  ['file-row 协议不再接纳 overlay 事件', inputOverlaySurface,
    fileRowProtocol.replace(" && eventRaw !== 'overlay'", '')],
  ['file-row overlay 协议丢失 requestId 绑定', inputOverlaySurface, fileRowProtocol.replace(
    "  if (event === 'overlay' && requestId.length === 0) {\n    return fileRowEnvelopeReject('overlay-missing-request-id');\n  }\n", '')],
  ['无正文 file-row Modal 可见退回 bodyReady', inputOverlaySurface.replace(
    'if (this.fileRowHostEnabled?.() === true) {\n      return this.fileRowWebModalVisible() ? 1 : 0;\n    }',
    'if (this.fileRowHostEnabled?.() === true) {\n      return this.bodyReady ? 1 : 0;\n    }'), fileRowProtocol],
  ['file-row 纯 toast 仍接管命中', inputOverlaySurface.replace(
    'return this.fileRowWebModalInteractive() ? HitTestMode.Default : HitTestMode.None;',
    'return this.fileRowWebModalVisible() ? HitTestMode.Default : HitTestMode.None;'), fileRowProtocol],
  ['file-row 独立 Modal 可见仍被普通状态卡遮挡', inputOverlaySurface.replace(
    '!(this.fileRowHostEnabled?.() === true && this.fileRowWebModalVisible())', 'true'), fileRowProtocol],
]) {
  const judged = judgeFileRowOverlay(mutatedSurface, mutatedProtocol);
  const red = judged.length > 0;
  console.log(`  ${red ? '✅' : '❌'} ${label} ⇒ ${red ? `判红（${judged.length} 处）` : '未判红（门禁没牙）'}`);
  if (!red) { ok = false; }
}
console.log(ok ? '\n✅ 自检通过。' : '\n❌ 自检失败。');
process.exit(ok ? 0 : 3);
