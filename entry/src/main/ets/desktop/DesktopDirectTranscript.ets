import { projectWireRecord, Speaker, ToolState, TrajectoryKind } from 'appstate';
import { getArray, getBoolean, getNumber, getRecord, getString } from 'connection';
import { DesktopContextMessageTimeline } from './DesktopContextMessageModel';
import type { DesktopContextMessage } from './DesktopContextMessageModel';
import { desktopHideActionCardFences } from './DesktopActionCards';
import { projectDesktopSettledAssistant } from './DesktopConversation';
import type { DesktopTranscriptItem, DesktopSettledAssistantBlock } from './DesktopConversation';
import { DesktopToolLog, desktopToolTranscriptItem, mergeDesktopToolTranscriptItems } from './DesktopToolLog';
import type { DesktopToolStep } from './DesktopToolLog';
import { DesktopTranscriptTurnTimeline } from './DesktopTranscriptPresentation';
import type { DesktopTranscriptTurn } from './DesktopTranscriptPresentation';

export interface DesktopDirectTranscript {
  sessionId: string;
  items: DesktopTranscriptItem[];
  turns: DesktopTranscriptTurn[];
}

export class DesktopDirectTranscriptExpansion {
  readonly turns: Map<number, boolean> = new Map<number, boolean>();
  processes: string[] = [];
  reasoning: string[] = [];
  contexts: string[] = [];
  inspectedTool: string = '';
}

function localToolStep(step: DesktopToolStep): boolean {
  const state = step.item.toolState;
  return step.resultSequence >= 0 && !step.interrupted && !step.nested && step.depth === 0 &&
    step.questionExit === undefined && step.item.toolName !== 'ask_user_question' &&
    step.cordis === undefined && step.timeline === undefined && step.skill === undefined &&
    (state === ToolState.SUCCESS || state === ToolState.FAILED || state === ToolState.REJECTED);
}

/** Replay only the bounded, validated Host events from a committed local workspace read. */
export function desktopDirectTranscript(sessionId: string, records?: Object[]): DesktopDirectTranscript | undefined {
  if (!sessionId || records === undefined) { return undefined; }
  const timeline = new DesktopTranscriptTurnTimeline();
  const contexts = new DesktopContextMessageTimeline();
  const tools = new DesktopToolLog();
  const items: DesktopTranscriptItem[] = [];
  let contextCount = 0;
  let activeTurn = 0;
  for (const record of records) {
    timeline.observe(record);
    contexts.observe(record);
    tools.observe(record);
    const event = getRecord(record, 'event');
    const type = getString(event, 'type');
    const data = getRecord(event, 'data');
    const turn = getNumber(data, 'turn') ?? 0;
    if (type === 'turn/start' && turn > 0) { activeTurn = turn; }
    if (type === 'turn/end') { activeTurn = 0; }
    if (type !== 'user/message' && type !== 'assistant/message') { continue; }

    if (type === 'user/message') {
      const source = getString(getRecord(data, 'source'), 'kind');
      if (source === 'runtime-context' || source === 'time-context') {
        contextCount++;
        continue;
      }
      if (source !== 'user') { return undefined; }
    }
    const message = projectWireRecord(record);
    if (message === undefined || message.kind !== TrajectoryKind.MESSAGE || message.internal ||
      message.speaker === Speaker.SYSTEM || getBoolean(data, 'interrupted') === true) {
      return undefined;
    }
    const assistantBlocks = message.speaker === Speaker.ASSISTANT ? projectDesktopSettledAssistant(data) : undefined;
    if (assistantBlocks?.some((block: DesktopSettledAssistantBlock): boolean =>
      block.kind !== 'text' && block.kind !== 'reasoning')) { return undefined; }
    if (message.speaker === Speaker.ASSISTANT) { message.body = desktopHideActionCardFences(message.body); }
    const visible = assistantBlocks === undefined ? message.body.trim().length > 0 : assistantBlocks.length > 0;
    if (visible) {
      items.push({ id: message.id, sequence: getNumber(event, 'seq') ?? -1,
        turn: turn || activeTurn || undefined, message: message, assistantBlocks: assistantBlocks });
    }
  }
  const contextRows = contexts.rows();
  if (contextRows.length !== contextCount) { return undefined; }
  for (const context of contextRows) {
    if (context.kind !== 'context' || context.form !== 'snapshot' ||
      (context.sourceKind !== 'runtime-context' && context.sourceKind !== 'time-context')) { return undefined; }
    const id = `context:${sessionId}:${context.id}`;
    items.push({ id: id, sequence: context.sequence, contextMessage: context, turn: context.turn });
  }
  for (const group of tools.groups()) {
    if (group.steps.some((step: DesktopToolStep): boolean => !localToolStep(step))) { return undefined; }
    const item = desktopToolTranscriptItem(sessionId, group, group.steps.slice());
    if (item !== undefined) { items.push(item); }
  }
  if (items.length === 0) { return undefined; }
  items.sort((left: DesktopTranscriptItem, right: DesktopTranscriptItem): number => left.sequence - right.sequence);
  const transcript: DesktopTranscriptItem[] = [];
  for (const item of items) {
    if (!mergeDesktopToolTranscriptItems(transcript[transcript.length - 1], item)) { transcript.push(item); }
  }
  return { sessionId: sessionId, items: transcript, turns: timeline.turns() };
}

function sameToolStep(left: DesktopToolStep, right: DesktopToolStep): boolean {
  return left.id === right.id && left.sequence === right.sequence && left.resultSequence === right.resultSequence &&
    left.step === right.step && left.depth === right.depth && left.interrupted === right.interrupted &&
    left.error === right.error && left.item.toolName === right.item.toolName && left.item.toolArgs === right.item.toolArgs &&
    left.item.toolState === right.item.toolState && left.item.toolOutput === right.item.toolOutput;
}

function sameContext(left: DesktopContextMessage, right: DesktopContextMessage | undefined): boolean {
  if (right === undefined || left.id !== right.id || left.sequence !== right.sequence || left.time !== right.time ||
    left.turn !== right.turn || left.sourceKind !== right.sourceKind || left.kind !== right.kind ||
    left.form !== right.form || left.producerRole !== right.producerRole || left.producerLabel !== right.producerLabel) {
    return false;
  }
  const leftSections = getArray(left.source, 'sections') ?? [];
  const rightSections = getArray(right.source, 'sections') ?? [];
  return leftSections.length === rightSections.length && leftSections.every((section: Object, index: number): boolean =>
    getString(section, 'name') === getString(rightSections[index], 'name') &&
    getString(section, 'text') === getString(rightSections[index], 'text')) &&
    left.content.length === right.content.length && left.content.every((block: Object, index: number): boolean =>
      getString(block, 'type') === getString(right.content[index], 'type') &&
      getString(block, 'text') === getString(right.content[index], 'text'));
}

function isTranscriptDetail(item: DesktopTranscriptItem): boolean {
  return item.process !== undefined || item.contextMessage !== undefined;
}

export function desktopDirectTranscriptDetailsMatch(direct: DesktopDirectTranscript, live: DesktopTranscriptItem[]): boolean {
  const localDetails = direct.items.filter(isTranscriptDetail);
  const liveDetails = live.filter(isTranscriptDetail);
  if (localDetails.length !== liveDetails.length) { return false; }
  for (let index = 0; index < localDetails.length; index++) {
    const item = localDetails[index];
    const projected = liveDetails[index];
    if (item.id !== projected.id || item.sequence !== projected.sequence) { return false; }
    if (item.contextMessage !== undefined && !sameContext(item.contextMessage, projected.contextMessage)) { return false; }
    const local = item.process;
    if (local === undefined) { continue; }
    const remote = projected.process;
    if (remote === undefined || local.turn !== remote.turn || local.steps.length !== remote.steps.length ||
      !local.steps.every((step: DesktopToolStep, index: number): boolean => sameToolStep(step, remote.steps[index]))) {
      return false;
    }
  }
  return true;
}
