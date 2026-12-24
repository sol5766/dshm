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
  if (proxyBlock === undefined) {
    problems.push('overlay 必须单独注册为 __DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__，overlay 模式 methodList 只含契约四项');
  } else {
    /*
     * R52-1 真实实现：同一单一 javaScriptProxy 的 methodList 为
     *   overlay 模式 ? INPUT_OVERLAY_PROXY_METHODS（恒为契约四项）
     *   : (this.settingsCompatProxyMethods?.() ?? [])（默认关空表；仅开关 true + settings 注入 compatPush）
     * 字面锚点必须精确匹配，不允许兜底为任意数组/额外方法或绕过默认关守卫。
     */
    const methodListMatch = proxyBlock.match(
      /methodList:\s*this\.inputOverlayMode\(\)\s*\?\s*INPUT_OVERLAY_PROXY_METHODS\s*:\s*\(this\.settingsCompatProxyMethods\?\.\(\)\s*\?\?\s*\[\]\)(?=\s*,\s*controller:)/);
    if (methodListMatch === null) {
      problems.push('overlay JSProxy methodList 必须且只能为 overlay ? INPUT_OVERLAY_PROXY_METHODS : (settingsCompatProxyMethods() ?? [])');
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

const selfTest = process.argv.includes('--self-test');
const srcs = {};
const problems = [];
const inputOverlayContract = readFileSync(join(ROOT, INPUT_OVERLAY_CONTRACT), 'utf8');
const inputOverlaySurface = readFileSync(join(ROOT, INPUT_OVERLAY_SURFACE), 'utf8');
const inputOverlayCoordinator = readFileSync(join(ROOT, COMPAT_SHADOW_COORDINATOR), 'utf8');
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
  judgeInputOverlay(inputOverlaySurface, inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator));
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
    '(this.settingsCompatProxyMethods?.() ?? [])', '[]'), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
  ['methodList 非 overlay 分支绕过 settingsCompatProxyMethods', inputOverlaySurface.replace(
    '(this.settingsCompatProxyMethods?.() ?? [])', "DESKTOP_COMPAT_PUSH_METHODS"), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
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
    'this.inputOverlayMode() ? INPUT_OVERLAY_PROXY_METHODS :', "this.inputOverlayMode() ? [...INPUT_OVERLAY_PROXY_METHODS, 'compatPush'] :"), inputOverlayContract, srcs.entry, srcs.phone, inputOverlayCoordinator],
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
console.log(ok ? '\n✅ 自检通过。' : '\n❌ 自检失败。');
process.exit(ok ? 0 : 3);
