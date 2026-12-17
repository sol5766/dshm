#!/usr/bin/env node
/**
 * 桌面强制 MAIN 启动路由门禁（与 knock / AI 门禁独立）。
 *
 * 钉住以下不变量：
 *   1. 校验助手只接受 MAIN + 白名单动作（含诊断页/待处理事项）/ 可解析的通知路由；
 *      SESSION 与未知/畸形动作 fail-closed；
 *   2. EntryAbility 冷路径让校验通过的 MAIN 启动进入原生工作台并写入窗口级 LocalStorage，
 *      保留 Web 回退与 AppStorage 兼容通道；
 *   3. EntryAbility 热路径不再 replaceUrl 弹走已挂载的原生工作台，而是写同一个窗口槽位；
 *   4. 原生主窗接管的冷/热 Want 不进全局 AppStorage，并发 Web 会话窗无法消费；
 *      主窗临时落回 Web 时仍保留兼容发布；
 *   5. DesktopWorkspace 读后清空、每个 Want 一封信（相同目标可重复）、未就绪时最新请求胜出、
 *      就绪后经既有会话流程分发；显式 routed/remote 请求压制旧本地快照；失败沿用既有 toast；
 *   6. platform 的 SESSION 指定子窗通知行为未被本改动触碰，账号回跳 / Host 授权仍在。
 *
 * 根目录由脚本路径推导，不依赖调用方 cwd。--self-test 用变异臂验证每条不变量都能判红。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  ability: 'entry/src/main/ets/entryability/EntryAbility.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  helper: 'entry/src/main/ets/desktop/DesktopLaunchRoute.ets',
  json: 'connection/src/main/ets/protocol/JsonValue.ets',
  notify: 'appstate/src/main/ets/model/Notify.ets',
  registry: 'platform/src/main/ets/window/WindowRegistry.ets',
  index: 'entry/src/main/ets/pages/IndexContent.ets',
};

function readAll() {
  const sources = {};
  for (const [key, relative] of Object.entries(FILES)) {
    const path = join(ROOT, relative);
    sources[key] = existsSync(path) ? readFileSync(path, 'utf8') : '';
  }
  return sources;
}

function methodBody(source, signature) {
  const signatureAt = source.indexOf(signature);
  const openAt = signatureAt < 0 ? -1 : source.indexOf('{', signatureAt + signature.length);
  if (openAt < 0) return '';
  let depth = 0;
  let quote = '';
  let lineComment = false;
  let blockComment = false;
  let escaped = false;
  for (let i = openAt; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; i += 1; }
      continue;
    }
    if (quote !== '') {
      if (escaped) escaped = false;
      else if (char === '\\\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (char === '\'' || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return source.slice(openAt + 1, i);
  }
  return '';
}

export function collectProblems(sources = readAll()) {
  const problems = [];
  for (const [key, relative] of Object.entries(FILES)) {
    if ((sources[key] ?? '').length === 0) problems.push(`缺少 ${relative}`);
  }
  if (problems.length > 0) return problems;

  try { checkLaunchEnvelope(sources); }
  catch (error) { problems.push('启动信封实际回放失败：' + error.message); }

  const helper = sources.helper;
  const validate = methodBody(helper, 'export function validateDesktopLaunch(kind: WindowKind, action: string, routeJson: string,');
  if (validate.length === 0) {
    problems.push('helper 缺少 validateDesktopLaunch');
  } else {
    if (!validate.includes('kind !== WindowKind.MAIN')) {
      problems.push('validateDesktopLaunch 未拒绝非 MAIN 窗口');
    }
    if (!validate.includes("normalizedAction === 'new-session'") ||
      !validate.includes("normalizedAction === 'open-session'")) {
      problems.push('启动动作白名单不完整（new-session / open-session）');
    }
    if (!validate.includes('parseNotifyRoute(routeJson)')) {
      problems.push('通知路由未走 fail-closed 解析 parseNotifyRoute');
    }
    if (!validate.includes("route.page === 'diagnostics'")) {
      problems.push('诊断类通知未进入原生路由（冷启动会退回 Web）');
    }
    if (!validate.includes("route.page === 'pending' ? 'open-pending' : 'open-session'")) {
      problems.push('待处理事项未保留专用动作（会被当成普通开会话）');
    }
    if (!validate.includes('route.sessionId === undefined || route.sessionId.length === 0')) {
      problems.push('无 sessionId 的通知路由未 fail-closed');
    }
  }
  if (!helper.includes('sessionId: string, serial: number)')) {
    problems.push('启动信封缺少按 Want 生成的 serial 参数');
  }
  if (helper.includes('key: string') || helper.includes('request.key') || helper.includes("'key':")) {
    problems.push('启动信封仍带目标派生 key（会去重掉相同目标的不同 Want）');
  }
  const decode = methodBody(helper, 'export function decodeDesktopLaunchRequest(text: string)');
  if (!decode.includes("action !== 'open-session' && action !== 'new-session' &&") ||
    !decode.includes("action !== 'open-pending'") || !decode.includes("action !== 'open-diagnostics'")) {
    problems.push('decodeDesktopLaunchRequest 未再次校验完整动作白名单');
  }
  if (!decode.includes("getNumber(parsed, 'serial')")) {
    problems.push('decodeDesktopLaunchRequest 未用安全解析读取 serial');
  }
  if (!helper.includes("export const DESKTOP_LAUNCH_REQUEST_KEY: string = 'dshDesktopLaunchRequest';")) {
    problems.push('helper 未导出窗口级启动槽位常量');
  }
  if (helper.includes('Copyright')) {
    problems.push('新 helper 带无依据的版权作者声明');
  }

  const ability = sources.ability;
  const warmBody = methodBody(ability, 'private deliverNativeDesktopMainLaunch(): void');
  if (warmBody.length === 0) {
    problems.push('EntryAbility 缺少 deliverNativeDesktopMainLaunch（旧方法未改名）');
  } else {
    if (warmBody.includes('replaceUrl')) {
      problems.push('热路径仍用 replaceUrl 弹走已挂载的原生工作台');
    }
    if (!warmBody.includes('DESKTOP_LAUNCH_REQUEST_KEY')) {
      problems.push('热路径未把校验目标写入窗口级 LocalStorage');
    }
    if (!warmBody.includes("storage.get<boolean>('dshDesktopWorkspaceActive') !== true")) {
      problems.push('热路径缺少「原生工作台已挂载」守卫');
    }
    if (!warmBody.includes('desktopWorkspaceEnabled(this.context)')) {
      problems.push('热路径缺少 Native 工作台偏好守卫');
    }
    if (!warmBody.includes('request === undefined')) {
      problems.push('热路径校验失败未 fail-closed（可能误 eject）');
    }
    if (!warmBody.includes('this.desktopLaunchSerial')) {
      problems.push('热路径信封未带按 Want 生成的 serial');
    }
  }
  if (ability.includes('showWebForLaunchAction')) {
    problems.push('旧方法名 showWebForLaunchAction 仍存在');
  }
  const onNewWant = methodBody(ability, 'onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void');
  if (!onNewWant.includes('this.deliverNativeDesktopMainLaunch();')) {
    problems.push('onNewWant 未调用新的启动分发');
  }
  if (!onNewWant.includes('this.applyLaunchParams(want, true);')) {
    problems.push('onNewWant 未按 warm 路径发布启动参数');
  }
  if (!onNewWant.includes('this.handleAuthReturnWant(want);')) {
    problems.push('onNewWant 丢失账号回跳 dsh://open 处理');
  }
  if (!ability.includes("const AUTH_RETURN_URI: string = 'dsh://open';")) {
    problems.push('EntryAbility 丢失 dsh://open 常量');
  }
  if (!ability.includes('this.applyLaunchParams(want, false);')) {
    problems.push('onCreate 未按 cold 路径发布启动参数');
  }
  if (!ability.includes('this.applyHostLaunchParams(want.parameters);')) {
    problems.push('EntryAbility 丢失 Host 授权参数发布');
  }
  const applyBody = methodBody(ability, 'private applyLaunchParams(want: Want, warm: boolean): void');
  if (applyBody.length === 0) {
    problems.push('EntryAbility 缺少带 cold/warm 判据的 applyLaunchParams');
  } else {
    if (!applyBody.includes('this.desktopLaunchSerial += 1;')) {
      problems.push('没有按 Want 生成 serial');
    }
    if (!applyBody.includes('if (!skipGlobalLaunch)')) {
      problems.push('没有「跳过全局启动发布」的判据');
    }
    if (!applyBody.includes("storage.get<boolean>('dshDesktopWorkspaceActive') === true")) {
      problems.push('warm 跳过发布未绑定原生工作台已挂载');
    }
    if (!applyBody.includes('const hasLaunchPayload: boolean = parsed.action.length > 0 || parsed.routeJson.length > 0;')) {
      problems.push('cold 跳过发布未绑定「已识别目标」');
    }
    if (!applyBody.includes('validateDesktopLaunch(parsed.kind, parsed.action, parsed.routeJson,')) {
      problems.push('cold 跳过发布未复用安全解析');
    }
    const guarded = methodBody(applyBody, 'if (!skipGlobalLaunch)');
    for (const key of ['KEY_LAUNCH_KIND', 'KEY_LAUNCH_SESSION_ID', 'KEY_LAUNCH_TITLE',
      'KEY_LAUNCH_ROUTE_JSON', 'KEY_LAUNCH_ACTION']) {
      if (!guarded.includes(key)) {
        problems.push(`全局启动键 ${key} 未置于跳过判据保护下`);
      }
    }
    if (!guarded.includes('AppStorage.setOrCreate<string>')) {
      problems.push('兼容 Web 路径失去 AppStorage 发布');
    }
  }
  for (const event of ['onWindowStageCreate', 'onWindowStageRestore']) {
    const body = methodBody(ability, event + '(windowStage: window.WindowStage): void');
    if (!body.includes('this.setupWindowStage(windowStage);')) problems.push(event + ' 未接入统一窗口初始化');
  }
  const stageBody = methodBody(ability, 'private setupWindowStage(windowStage: window.WindowStage): void');
  const delivery = methodBody(ability, 'private deliverContinueNotice(): void');
  const receiver = methodBody(sources.workspace, 'private onDesktopContinueChanged(): void');
  if (!stageBody.includes('this.continuePageStorage = nativeWorkspace ? pageStorage : undefined;') ||
    !stageBody.includes('this.deliverContinueNotice();') || !delivery.includes('this.continueLaunchSerial !== this.desktopLaunchSerial') ||
    !delivery.includes("storage.setOrCreate<string>('dshDesktopContinueRequest'") ||
    !delivery.includes("AppStorage.setOrCreate<string>('dshContinueOpenJson'") ||
    !ability.includes("storage?.get<string>('dshDesktopSessionId')") ||
    !ability.includes("storage?.get<string>('dshDesktopContinueTitle')")) {
    problems.push('接续必须读写本窗口的原生会话，并保留 Web 兼容路径');
  }
  if (!receiver.includes('this.pendingDesktopLaunch = request;') || !receiver.includes('owner.refreshSessions()') ||
    !receiver.includes('this.data !== owner') || !receiver.includes('this.hostUrl !== host') ||
    !receiver.includes('this.sessionId !== selected') || !receiver.includes('this.continueRequestSerial !== request.serial') ||
    !receiver.includes('HostStore.isLocalOrigin') || !receiver.includes('this.dispatchDesktopLaunch(request);') ||
    !sources.workspace.includes("@LocalStorageLink('dshDesktopContinueRequest') @Watch('onDesktopContinueChanged')")) {
    problems.push('接续缺少冷启动挂起、热刷新或窗口状态保护');
  }
  const startup = methodBody(ability, 'private scheduleHostStartAfterFirstFrame(delayMs: number): void');
  if (!startup.includes('await this.continueImport;') || startup.indexOf('await this.continueImport;') > startup.indexOf('this.autoStartHostForDiagnosis();') ||
    (startup.match(/this\.autoStartHostForDiagnosis\(/g) ?? []).length !== 1 ||
    !methodBody(ability, 'private prepareEarlyDesktopHost(').includes('this.continueImport !== null')) {
    problems.push('接续必须等待会话落位后单次启动宿主');
  }
  if (!stageBody.includes('validateDesktopLaunch(')) {
    problems.push('冷路径未校验 MAIN 启动目标');
  }
  if (!stageBody.includes('this.desktopLaunchSerial')) {
    problems.push('冷路径信封未带按 Want 生成的 serial');
  }
  if (!stageBody.includes('launchRequest !== undefined ||')) {
    problems.push('冷路径仍把 routed MAIN 排除在原生工作台之外');
  }
  if (!stageBody.includes('DESKTOP_LAUNCH_REQUEST_KEY')) {
    problems.push('冷路径未把校验目标写入窗口级 LocalStorage');
  }
  if (!stageBody.includes('desktopWorkspaceEnabled(this.context)')) {
    problems.push('冷路径缺少 Native 工作台偏好守卫');
  }
  if (!stageBody.includes('WEB_WORKSPACE_PAGE')) {
    problems.push('冷路径丢失 Web 兼容回退');
  }

  const workspace = sources.workspace;
  if (!workspace.includes("@LocalStorageLink('dshDesktopLaunchRequest') @Watch('onDesktopLaunchRequestChanged')")) {
    problems.push('DesktopWorkspace 未监听窗口级启动槽位');
  }
  if (workspace.includes('consumedDesktopLaunchKeys')) {
    problems.push('仍按目标去重，相同目标的不同 Want 会被吞掉');
  }
  if (workspace.includes('request.key')) {
    problems.push('仍按目标派生 key 处理信封');
  }
  if (workspace.includes('key=%{public}s')) {
    problems.push('日志仍在输出按目标派生的内容（可能含 sessionId）');
  }
  // R26-3：文件开头新增 DesktopMainConversationHost 也有 aboutToAppear，锚点必须取 DesktopWorkspace 自己的方法体。
  const workspaceStruct = workspace.slice(workspace.indexOf('struct DesktopWorkspace {'));
  const appear = methodBody(workspaceStruct, 'aboutToAppear(): void');
  if (!appear.includes('this.onDesktopLaunchRequestChanged();')) {
    problems.push('冷启动未在 aboutToAppear 显式消费初始值');
  }
  if (!appear.includes('this.pendingDesktopLaunch === undefined')) {
    problems.push('显式启动请求未压制冷启动旧本地快照');
  }
  const changed = methodBody(workspace, 'private onDesktopLaunchRequestChanged(): void');
  if (!changed.includes("this.desktopLaunchRequest = ''")) {
    problems.push('消费后未清空槽位');
  }
  if (changed.indexOf("this.desktopLaunchRequest = ''") > changed.indexOf('this.dispatchDesktopLaunch(request)')) {
    problems.push('未在分发前清空槽位（信封可能重复消费）');
  }
  if (!changed.includes('this.pendingDesktopLaunch = request;')) {
    problems.push('未实现未就绪时的挂起请求');
  }
  if (!changed.includes('!this.ready')) {
    problems.push('未区分权威数据是否就绪');
  }
  if (!workspace.includes('this.dispatchPendingDesktopLaunch();')) {
    problems.push('权威数据就绪后未消费挂起请求');
  }
  const pending = methodBody(workspace, 'private dispatchPendingDesktopLaunch(): void');
  if (!pending.includes('this.pendingDesktopLaunch = undefined;')) {
    problems.push('启动目标已消费后仍阻断正常会话恢复');
  }
  const dispatch = methodBody(workspace, 'private dispatchDesktopLaunch(request: DesktopLaunchRequest, fromStartup: boolean = false): void');
  if (!dispatch.includes('this.openSessionById(request.sessionId)')) {
    problems.push('open-session 未复用既有会话打开流程');
  }
  if (!dispatch.includes('this.newSession()')) {
    problems.push('new-session 未复用既有新建会话流程');
  }
  if (!dispatch.includes("request.action === 'open-diagnostics'") ||
    !dispatch.includes('this.openDiagnosticsSurface(fromStartup);')) {
    problems.push('原生工作台未承接诊断类通知');
  }
  if (!dispatch.includes("request.action !== 'open-session' && request.action !== 'open-pending'")) {
    problems.push('待处理事项动作未进入原生分发');
  }
  if (!workspace.includes(`AppStorage.setOrCreate<string>('dshLaunchRouteJson', '{"page":"diagnostics"}')`)) {
    problems.push('诊断路由未交给索引壳消费（设置壳看不到诊断面板）');
  }
  /*
   * 失败打开的用户反馈在 i18n 批次里从字面量换成了资源（字面量只剩注释）。
   * 判据跟着实现走：Toast 必须用 desktop_frame_session_unavailable 这个键，
   * 且 openSessionById 仍把「会话暂不可用」作为注释里的行为约定。
   */
  if (!workspace.includes("$r('app.string.desktop_frame_session_unavailable')")) {
    problems.push('丢失既有失败打开反馈');
  }
  const groups = methodBody(workspace,
    'private updateGroups(workspaces: DesktopWorkspaceRow[], sessions: SessionListItem[], newPins: string[]): void');
  if (!groups.includes('this.pendingDesktopLaunch === undefined')) {
    problems.push('显式启动请求未参与 updateGroups 的旧快照守卫');
  }

  const index = sources.index;
  if (!index.includes("@StorageProp('dshLaunchRouteJson') @Watch('onLaunchRouteJsonChanged')")) {
    problems.push('索引壳未监听诊断路由（设置壳已挂载时路由会被搁置）');
  }
  const indexAppear = methodBody(index, 'aboutToAppear(): void');
  if (!indexAppear.includes('this.applyLaunchRoute();')) {
    problems.push('设置壳 aboutToAppear 未消费启动路由（诊断通知先发布再开设置会落空）');
  }
  if (!index.includes('this.selectTab(NavTab.PENDING)') || !index.includes('this.openDiagnostics()')) {
    problems.push('索引壳丢失 pending / diagnostics 路由去向');
  }

  const registry = sources.registry;
  if (!registry.includes('params[PARAM_WINDOW_KIND] = WindowKind.SESSION;')) {
    problems.push('SESSION 指定子窗的通知行为被改动');
  }
  if (!registry.includes('kindRaw === WindowKind.SESSION ? WindowKind.SESSION : WindowKind.MAIN')) {
    problems.push('WindowKind 解析被改动');
  }

  return problems;
}

function checkLaunchEnvelope(sources) {
  const route = methodBody(sources.notify, 'export function parseNotifyRoute(');
  const pages = sources.notify.match(/export const NOTIFY_PAGES: string\[\] = ([^;]+);/)?.[1];
  assert.ok(route && pages);
  const model = sources.helper.replace(/^import [^\n]*\n/gm, '');
  const content = `const WindowKind = { MAIN: 'main', SESSION: 'session' };
    const NOTIFY_PAGES = ${pages};
    ${sources.json}
    function parseNotifyRoute(json: string) {${route}}
    ${model}`.replace(/^export /gm, '');
  const evaluate = new Function(stripTypeScriptTypes(content) +
    '\nreturn { validateDesktopLaunch, encodeDesktopLaunchRequest, decodeDesktopLaunchRequest };');
  const { validateDesktopLaunch, encodeDesktopLaunchRequest, decodeDesktopLaunchRequest } = evaluate();
  // 回放真实窗口分发与工作台消费方法。让刷新回调停在可控制的时间点，以便插入切窗等事件。
  const globalWrites = [];
  const windowWrites = new Map();
  const replayBody = (source, signature) => stripTypeScriptTypes('function run() {\n' + methodBody(source, signature) +
    '\n}').concat('\nreturn run.call(this);');
  const deliver = new Function('AppStorage', 'validateDesktopLaunch', 'encodeDesktopLaunchRequest',
    'desktopStartupExternalHostRequested', replayBody(sources.ability, 'private deliverContinueNotice(): void'));
  const ability = {
    pendingContinueNotice: { sid: 'qa-session', title: 'qa-title' }, windowStageReady: false,
    launchParams: { kind: 'main' }, continueLaunchSerial: 4, desktopLaunchSerial: 4, continueInitialSession: '',
    continuePageStorage: { get: key => windowWrites.get(key), setOrCreate: (key, value) => windowWrites.set(key, value) },
  };
  const send = () => deliver.call(ability, { setOrCreate: (...args) => globalWrites.push(args) },
    validateDesktopLaunch, encodeDesktopLaunchRequest, false);
  send();
  assert.equal(windowWrites.size, 0);
  ability.windowStageReady = true;
  send();
  assert.equal(globalWrites.length, 0);
  const envelope = windowWrites.get('dshDesktopContinueRequest');
  assert.equal(decodeDesktopLaunchRequest(envelope).sessionId, 'qa-session');
  assert.equal(ability.pendingContinueNotice, undefined);
  ability.continuePageStorage = undefined;
  ability.pendingContinueNotice = { sid: 'web', title: '' };
  send();
  assert.equal(globalWrites[0][0], 'dshContinueOpenJson');

  const replay = signature => new Function('decodeDesktopLaunchRequest', 'HostStore', 'desktopWorkspaceSelectionHost',
    replayBody(sources.workspace, signature));
  const receive = replay('private onDesktopContinueChanged(): void');
  const drain = replay('private dispatchPendingDesktopLaunch(): void');
  const run = (fn, state) => fn.call(state, decodeDesktopLaunchRequest, { isLocalOrigin: url => url === 'local' }, url => url);
  const opened = [];
  let finish;
  const page = () => ({
    desktopContinueRequest: envelope, startupMainWindow: true, pageActive: true, ready: true,
    hostUrl: 'local', sessionId: 'old', cancelLocalResumeIntent() {},
    data: { refreshSessions: () => ({ then: fn => { finish = fn; } }) },
    dispatchDesktopLaunch: request => opened.push(request.sessionId),
  });
  const cold = { ...page(), ready: false };
  run(receive, cold);
  assert.equal(cold.desktopContinueRequest, '');
  assert.equal(opened.length, 0);
  cold.ready = true;
  run(drain, cold);
  run(drain, cold);
  assert.deepEqual(opened, ['qa-session']);
  for (const change of [{ pageActive: false }, { data: {} }, { ready: false },
    { hostUrl: 'remote' }, { sessionId: 'changed' }, { continueRequestSerial: 5 }, {}]) {
    const hot = page();
    finish = undefined;
    run(receive, hot);
    assert.equal(opened.length, 1);
    Object.assign(hot, change);
    finish();
  }
  assert.deepEqual(opened, ['qa-session', 'qa-session']);
  const payload = '{"page":"sessions","sessionId":"qa-session"}';
  const one = validateDesktopLaunch('main', '', payload, '', 1);
  const two = validateDesktopLaunch('main', '', payload, '', 2);
  assert.deepEqual(decodeDesktopLaunchRequest(encodeDesktopLaunchRequest(one)),
    { serial: 1, action: 'open-session', sessionId: 'qa-session' });
  assert.deepEqual(decodeDesktopLaunchRequest(encodeDesktopLaunchRequest(two)),
    { serial: 2, action: 'open-session', sessionId: 'qa-session' });
  assert.notEqual(encodeDesktopLaunchRequest(one), encodeDesktopLaunchRequest(two));
  const diagnostics = validateDesktopLaunch('main', '', '{"page":"diagnostics"}', '', 5);
  assert.deepEqual(diagnostics, { serial: 5, action: 'open-diagnostics', sessionId: '' });
  assert.deepEqual(decodeDesktopLaunchRequest(encodeDesktopLaunchRequest(diagnostics)), diagnostics);
  const pending = validateDesktopLaunch('main', '',
    '{"page":"pending","sessionId":"qa-session","pendingId":"qa-pending"}', '', 6);
  assert.deepEqual(pending, { serial: 6, action: 'open-pending', sessionId: 'qa-session' });
  assert.deepEqual(decodeDesktopLaunchRequest(encodeDesktopLaunchRequest(pending)), pending);
  assert.equal(validateDesktopLaunch('main', '', '{"page":"pending"}', '', 7), undefined);
  assert.equal(validateDesktopLaunch('session', '', payload, '', 3), undefined);
  assert.equal(validateDesktopLaunch('main', '', '{"page":"unexpected","sessionId":"wrong"}', '', 4), undefined);
  assert.equal(decodeDesktopLaunchRequest('{"serial":"9","action":"new-session","sessionId":""}'), undefined);
}

if (process.argv.includes('--self-test')) {
  const sources = readAll();
  const baseline = collectProblems(sources);
  assert.deepEqual(baseline, [], '启动路由基线失败');
  const arms = [
    ...[
      ['ability', 'this.setupWindowStage(windowStage);'],
      ['ability', 'await this.continueImport;'],
      ['ability', "storage?.get<string>('dshDesktopSessionId')"],
      ['ability', "storage.setOrCreate<string>('dshDesktopContinueRequest'"],
      ['workspace', 'owner.refreshSessions()'],
      ['workspace', 'this.sessionId !== selected'],
      ['workspace', 'this.continueRequestSerial !== request.serial'],
    ].map(([key, needle]) => ({ name: '删除接续约束 ' + needle,
      mutate: s => ({ ...s, [key]: s[key].replaceAll(needle, '') }) })),
    {
      name: 'MAIN 守卫被移除（SESSION 也会接管）',
      mutate: (s) => ({ ...s, helper: s.helper.replace('kind !== WindowKind.MAIN', 'false') }),
    },
    {
      name: '通知路由不再 fail-closed 解析',
      mutate: (s) => ({ ...s, helper: s.helper.replace('parseNotifyRoute(routeJson)', 'undefined') }),
    },
    {
      name: '热路径恢复 replaceUrl eject',
      mutate: (s) => ({
        ...s,
        ability: s.ability.replace('storage.setOrCreate<string>(DESKTOP_LAUNCH_REQUEST_KEY, encodeDesktopLaunchRequest(request));',
          'ui.getRouter().replaceUrl({ url: WEB_WORKSPACE_PAGE });'),
      }),
    },
    {
      name: '冷路径再次排除 routed MAIN',
      mutate: (s) => ({ ...s, ability: s.ability.replace('launchRequest !== undefined ||', 'false ||') }),
    },
    {
      name: 'serial 不再按 Want 生成（相同目标被合并）',
      mutate: (s) => ({ ...s, ability: s.ability.replace('this.desktopLaunchSerial += 1;', '') }),
    },
    {
      name: '原生冷/热请求仍全局发布（跨窗可消费）',
      mutate: (s) => ({ ...s, ability: s.ability.replace('if (!skipGlobalLaunch)', 'if (true)') }),
    },
    {
      name: '就绪后不再消费挂起请求',
      mutate: (s) => ({ ...s, workspace: s.workspace.replace('this.dispatchPendingDesktopLaunch();', '') }),
    },
    {
      name: '显式启动不再压制旧本地快照',
      mutate: (s) => ({ ...s,
        workspace: s.workspace.replaceAll('this.pendingDesktopLaunch === undefined', 'true') }),
    },
    {
      name: '诊断路由不再进入原生（冷启动退回 Web）',
      mutate: (s) => ({ ...s, helper: s.helper.replace("route.page === 'diagnostics'", 'false') }),
    },
    {
      name: '原生工作台不承接诊断路由',
      mutate: (s) => ({ ...s, workspace: s.workspace.replace('this.openDiagnosticsSurface(fromStartup);', '') }),
    },
    {
      name: '待处理事项退化为普通开会话',
      mutate: (s) => ({ ...s, helper: s.helper.replace("route.page === 'pending' ? 'open-pending' : 'open-session'", "'open-session'") }),
    },
    {
      name: '索引壳不再监听诊断路由',
      mutate: (s) => ({ ...s, index: s.index.replace("@Watch('onLaunchRouteJsonChanged')", '') }),
    },
    {
      name: 'SESSION 指定子窗行为被改动',
      mutate: (s) => ({
        ...s,
        registry: s.registry.split('params[PARAM_WINDOW_KIND] = WindowKind.SESSION;').join(''),
      }),
    },
  ];
  let failures = 0;
  for (const arm of arms) {
    const problems = collectProblems(arm.mutate(sources));
    if (problems.length === 0) {
      failures += 1;
      console.log(`  ✗ 对照臂没判红：${arm.name}`);
    } else {
      console.log(`  ✓ 对照臂判红：${arm.name}（${problems.length} 条）`);
    }
  }
  console.log(`# 对照臂 ${arms.length - failures}/${arms.length} 通过`);
  process.exit(failures === 0 ? 0 : 1);
}

console.log('# 桌面强制 MAIN 启动路由门禁');
const problems = collectProblems();
if (problems.length === 0) {
  console.log('✅ 冷/热 MAIN 启动均进入原生工作台且不全局发布；相同目标可重复；SESSION 与未知动作保持既有行为。');
  process.exit(0);
}
for (const problem of problems) console.log(`  ✗ ${problem}`);
process.exit(1);
