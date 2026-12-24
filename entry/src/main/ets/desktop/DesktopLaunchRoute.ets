/**
 * 桌面强制 + 原生工作台偏好下的 MAIN 启动交付契约。
 *
 * EntryAbility 在冷/热两条路径上把**校验通过**的启动目标写进「本窗口」的
 * LocalStorage，已挂载的 DesktopWorkspace 负责读后清空并交给既有会话流程。
 *
 * 这里刻意不放 title / pendingId 等展示语义：原生工作台的标题与待决事项由
 * 权威数据决定，启动参数只回答「打开哪个会话」「是否新建会话」「打开诊断页」。
 *
 * fail-closed 是硬要求：未知动作、无法解析的通知路由、非 MAIN 窗口一律返回
 * undefined，调用方据此保持既有 Web 兼容路径 / 保持已挂载界面，不做无谓 eject。
 */

import { getNumber, getString, isRecord, parseJson } from 'connection';
import { parseNotifyRoute } from 'appstate';
import type { NotifyRoute } from 'platform';
import { WindowKind } from 'platform';

/** 窗口级 LocalStorage 槽位：EntryAbility 写，已挂载的 DesktopWorkspace 读后清空。 */
export const DESKTOP_LAUNCH_REQUEST_KEY: string = 'dshDesktopLaunchRequest';

/**
 * 校验后的 MAIN 启动目标。
 *
 * serial 由 EntryAbility 按 Want 生成，只是为了让「相同目标的不同 Want」产生
 * 不同的 LocalStorage 信封；它不参与业务语义，也不进入日志，更不能由目标推导。
 */
export interface DesktopLaunchRequest {
  serial: number;
  action: string;
  sessionId: string;
}

function requestOf(action: string, sessionId: string, serial: number): DesktopLaunchRequest {
  const request: DesktopLaunchRequest = { serial: serial, action: action, sessionId: sessionId };
  return request;
}

/**
 * 只有 MAIN + 白名单动作 / 可解析且带 sessionId 的通知路由才成立。
 *
 * 'open-session' 允许空 sessionId：这是「有目标动作但没有可用会话」的情形，
 * 必须走到权威数据就绪后再由既有反馈报告打开失败，而不是在这里丢弃。
 */
export function validateDesktopLaunch(kind: WindowKind, action: string, routeJson: string,
  sessionId: string, serial: number): DesktopLaunchRequest | undefined {
  if (kind !== WindowKind.MAIN) {
    return undefined;
  }
  const normalizedAction: string = action.trim();
  if (normalizedAction === 'new-session') {
    return requestOf('new-session', '', serial);
  }
  if (normalizedAction === 'open-session') {
    return requestOf('open-session', sessionId, serial);
  }
  if (routeJson.length > 0) {
    const route: NotifyRoute | undefined = parseNotifyRoute(routeJson);
    if (route === undefined) {
      return undefined;
    }
    // 诊断页不挂在会话上：通知路由本来就不带 sessionId，这里必须放行。
    // 否则冷启动会判成"无法原生承接"而退回 Web（P1 通知/深链接缺口的直接原因）。
    if (route.page === 'diagnostics') {
      return requestOf('open-diagnostics', '', serial);
    }
    if (route.sessionId === undefined || route.sessionId.length === 0) {
      return undefined;
    }
    // 待处理事项仍要落到它所属的会话（原生没有独立待决列表，审批卡在会话里），
    // 但动作单独命名，消费端才能按"待处理"语义处理而不是普通开会话。
    const action: string = route.page === 'pending' ? 'open-pending' : 'open-session';
    return requestOf(action, route.sessionId, serial);
  }
  return undefined;
}

export function encodeDesktopLaunchRequest(request: DesktopLaunchRequest): string {
  return JSON.stringify(request);
}

export function decodeDesktopLaunchRequest(text: string): DesktopLaunchRequest | undefined {
  if (text.length === 0) {
    return undefined;
  }
  const parsed: Object | undefined = parseJson(text);
  if (parsed === undefined || !isRecord(parsed)) {
    return undefined;
  }
  const serial: number | undefined = getNumber(parsed, 'serial');
  const action: string | undefined = getString(parsed, 'action');
  const sessionId: string | undefined = getString(parsed, 'sessionId');
  if (serial === undefined || !Number.isSafeInteger(serial) || serial <= 0 ||
    action === undefined || sessionId === undefined) {
    return undefined;
  }
  if (action !== 'open-session' && action !== 'new-session' &&
    action !== 'open-pending' && action !== 'open-diagnostics') {
    return undefined;
  }
  const request: DesktopLaunchRequest = { serial: serial, action: action, sessionId: sessionId };
  return request;
}
