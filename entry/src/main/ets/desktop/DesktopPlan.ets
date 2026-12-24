import { common } from '@kit.AbilityKit';
import { projectSessionPage } from 'appstate';
import { getBoolean, getNumber, getRecord, getString, parseJson, RemoteFailure, RpcResult, rpcFail, rpcOk } from 'connection';
import { SESSION_EVENTS_ENDPOINT, SESSION_PAGE_ENDPOINT } from 'dshcompat';
import { OPEN_LINK_CTX_KEY } from 'platform';
import type { DesktopHostActions } from './DesktopHostActions';

/** 模型层无 UI 上下文：经 EntryAbility 存入 AppStorage 的应用上下文读取任务专用文案资源；无资源回落英文。 */
function desktopPlanText(key: Resource, fallback: string): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return fallback;
}

export const DESKTOP_PLAN_INVALID_ADDRESS: string = 'plan/invalid-address';
export const DESKTOP_PLAN_NOT_FOUND: string = 'plan/not-found';

export interface DesktopPlanDocument {
  callId: string;
  title: string;
  markdown: string;
  sequence?: number;
  reviewKey?: string;
}

export interface DesktopSubmittedPlanDocument extends DesktopPlanDocument {
  sequence: number;
}

export interface DesktopPlanReview {
  document: DesktopPlanDocument;
  questionId: string;
  question: string;
  approve: string;
  approveDescription: string;
  summary: string;
}

export function desktopPlanTitle(markdown: string): string {
  const first = markdown.trim().split('\n', 1)[0] ?? '';
  return first.replace(new RegExp('^#{1,6}\\s+'), '').trim() ||
    desktopPlanText($r('app.string.desktop_l10n_r21_plan_title'), 'Plan');
}

const SUBMITTED_PLAN_HEADING: RegExp = new RegExp('^#\\s+(\\S[^\\r\\n]*)');

export function desktopSubmittedPlanTitle(markdown: string): string | undefined {
  return SUBMITTED_PLAN_HEADING.exec(markdown.trim())?.[1];
}

export function desktopPlanMode(projection?: Object): boolean | undefined {
  const plan = getRecord(getRecord(projection, 'values'), 'plan');
  const active = getBoolean(plan, 'active');
  return active === undefined ? undefined : (getBoolean(plan, 'pending') === true ? !active : active);
}

export function desktopSubmittedPlan(event?: Object): DesktopSubmittedPlanDocument | undefined {
  const kind = getString(event, 'type');
  if (kind !== 'tool/call' && kind !== 'tool/ptc-dispatch-start' && kind !== 'tool/ptc-dispatch') {
    return undefined;
  }
  const data = getRecord(event, 'data');
  if (getString(data, 'name') !== 'exit_plan_mode') {
    return undefined;
  }
  const callId = getString(data, kind === 'tool/call' ? 'callId' : 'subCallId') ?? '';
  const args = kind === 'tool/call' ? parseJson(getString(data, 'arguments') ?? '') : getRecord(data, 'arguments');
  const markdown = getString(args, 'plan') ?? '';
  const title = desktopSubmittedPlanTitle(markdown);
  const sequence = getNumber(event, 'seq') ?? -1;
  if (!callId || !Number.isSafeInteger(sequence) || sequence < 0 || title === undefined) {
    return undefined;
  }
  return { callId: callId, title: title, markdown: markdown, sequence: sequence };
}

function findPlanMarkdown(records: Object[], callId: string, sequence?: number): string {
  for (const row of records) {
    const plan = desktopSubmittedPlan(getRecord(row, 'event'));
    if (plan?.callId === callId && (sequence === undefined || plan.sequence === sequence)) { return plan.markdown; }
  }
  return '';
}

function planNotFound(): RpcResult {
  return rpcFail(new RemoteFailure(DESKTOP_PLAN_NOT_FOUND, '', ''));
}

function planReadCancelled(): RpcResult {
  return rpcFail(RemoteFailure.carrier(''));
}

export async function readDesktopPlan(host: DesktopHostActions, address: Object,
  target: DesktopPlanDocument, isCurrent: () => boolean): Promise<RpcResult> {
  if (!isCurrent()) { return planReadCancelled(); }
  const sequence = target.sequence;
  if (!target.callId || (sequence !== undefined && (!Number.isSafeInteger(sequence) || sequence < 0))) {
    return rpcFail(new RemoteFailure(DESKTOP_PLAN_INVALID_ADDRESS, '', ''));
  }
  try {
    if (sequence !== undefined) {
      const result = await host.call(SESSION_PAGE_ENDPOINT, {
        'address': address, 'throughSeq': sequence, 'maxMessages': 1
      });
      if (!isCurrent()) { return planReadCancelled(); }
      if (!result.ok) { return result; }
      const markdown = findPlanMarkdown(projectSessionPage(result.value).records, target.callId, sequence);
      return markdown ? rpcOk(markdown) : planNotFound();
    }

    // The first history read fixes the cut for this exact invocation lookup.
    const first = await host.call(SESSION_EVENTS_ENDPOINT, { 'address': address });
    if (!isCurrent()) { return planReadCancelled(); }
    if (!first.ok) { return first; }
    const throughSeq = getNumber(first.value, 'cursor');
    if (throughSeq === undefined || !Number.isSafeInteger(throughSeq) || throughSeq < 0) {
      return rpcFail(RemoteFailure.parse(''));
    }
    let previousCut = throughSeq + 1;
    let page = projectSessionPage(first.value);
    while (isCurrent()) {
      const markdown = findPlanMarkdown(page.records, target.callId);
      if (markdown) { return rpcOk(markdown); }
      const beforeSeq = getNumber(getRecord(page.records[0], 'event'), 'seq');
      if (!page.hasMore || beforeSeq === undefined) { return planNotFound(); }
      if (!Number.isSafeInteger(beforeSeq) || beforeSeq <= 0 || beforeSeq >= previousCut) {
        return rpcFail(RemoteFailure.parse(''));
      }
      previousCut = beforeSeq;
      const result = await host.call(SESSION_PAGE_ENDPOINT, {
        'address': address, 'throughSeq': throughSeq, 'beforeSeq': beforeSeq
      });
      if (!isCurrent()) { return planReadCancelled(); }
      if (!result.ok) { return result; }
      page = projectSessionPage(result.value);
    }
    return planReadCancelled();
  } catch (error) {
    if (!isCurrent()) { return planReadCancelled(); }
    if (error instanceof RemoteFailure) { return rpcFail(error); }
    return rpcFail(new RemoteFailure('plan/read-failed', error instanceof Error ? error.message : '', ''));
  }
}
