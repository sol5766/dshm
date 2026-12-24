import { Connection, EVENTS_RESULT_ENDPOINT, getArray, getBoolean, getField, getNumber, getRecord, getString } from 'connection';
import { RemoteEventFrameType, WATERFALL_APPROVAL, WATERFALL_QUESTION } from 'dshcompat';
import { DesktopSidebarPending } from './DesktopSidebarStatus';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopPlanTitle, DesktopPlanReview } from './DesktopPlan';
import { desktopPlanReviewCopy } from './DesktopPlanReviewCopy';
import type { RpcResult } from 'connection';
import type { DesktopQuestionDrafts, DesktopQuestionProgress } from './DesktopQuestionDrafts';

export interface DesktopQuestionOption {
  label: string;
  caption: string;
  recommended: boolean;
  detail: string;
}

export interface DesktopQuestion {
  id: string;
  prompt: string;
  detail: string;
  header: string;
  multi: boolean;
  custom: boolean;
  options: DesktopQuestionOption[];
}

export interface DesktopQuestionAnswer {
  id: string;
  selected: string[];
  custom?: string;
}

export interface DesktopApplicationApproval {
  questionId: string;
  title: string;
  detail: string;
  subject: string;
  icon: string;
  warns: boolean;
  approve: string;
  reject: string;
  always: string;
  display?: Object;
}

export interface DesktopApplicationApprovalCopy {
  title: string;
  detail: string;
  allowLabel: string;
}

interface DesktopQuestionState {
  progress?: DesktopQuestionProgress;
  held: boolean;
  hidden: boolean;
  submitted?: boolean;
  error?: ResourceStr;
}

interface DesktopContinuedAnswer {
  releaseSender: () => void;
}

export type DesktopQuestionReceiptPhase = 'sending' | 'sent' | 'confirming' | 'resubmit';

interface DesktopQuestionReceipt {
  event: DesktopInteraction;
  phase: DesktopQuestionReceiptPhase;
  carrierEnded: boolean;
  claimEnded: boolean;
  releaseSender: () => void;
}

interface DesktopQuestionWaitClaim {
  row: DesktopInteraction;
  stop?: () => void;
  phase: 'opening' | 'ready' | 'closed';
  deadline: number;
  timer: number;
  focused: boolean;
  pausedMs?: number;
}

interface DesktopQuestionProjection {
  sequence: number;
  inboxSequence: number;
  continued: DesktopInteraction[];
  queued: Set<string>;
  active: Set<string>;
  settled: Set<string>;
  submissions: Map<string, DesktopContinuedAnswer>;
}

export interface DesktopInteraction {
  id: string;
  sessionId: string;
  callId: string;
  tool: string;
  reason: string;
  displayReason?: Object;
  approvalSubmitting?: boolean;
  approvalError?: ResourceStr;
  presentationOrder?: number;
  kind: string;
  questions: DesktopQuestion[];
  continued: boolean;
  timed: boolean;
  planReview?: DesktopPlanReview;
  applicationApproval?: DesktopApplicationApproval;
  applicationApprovalCopy?: DesktopApplicationApprovalCopy;
  reviewHidden?: boolean;
  questionProgress?: DesktopQuestionProgress;
  questionHidden?: boolean;
  questionHeld?: boolean;
  questionTimedOut?: boolean;
  waitDelegated?: boolean;
  questionReceipt?: DesktopQuestionReceiptPhase;
  questionError?: ResourceStr;
  waitReady?: boolean;
  waitDeadline?: number;
  waitPausedMs?: number;
}

export function desktopIsOrdinaryQuestion(row: DesktopInteraction | undefined): boolean {
  return row?.kind === 'question' && row.applicationApproval === undefined && row.planReview === undefined;
}

const RECOMMENDED = new RegExp('\\s*(?:\\((?:recommended|推荐)\\)|（(?:recommended|推荐)）)\\s*$', 'i');

export function desktopQuestionOption(label: string, detail: string): DesktopQuestionOption {
  return { label: label, caption: label.replace(RECOMMENDED, '') || label,
    recommended: RECOMMENDED.test(label), detail: detail };
}

function planReviewOf(raw: Object, questions: DesktopQuestion[], requestId: string): DesktopPlanReview | undefined {
  const entry = getArray(raw, 'questions')?.[0];
  const intent = getRecord(entry, 'intent');
  const question = questions[0];
  const markdown = getString(entry, 'detail');
  const approve = getString(intent, 'approve') ?? '';
  if (questions.length !== 1 || getArray(raw, 'questions')?.length !== 1 ||
    getString(intent, 'kind') !== 'plan-review' || markdown === undefined || question.multi ||
    question.options.length > 2 || !approve) {
    return undefined;
  }
  const approvalOption = question.options.find((option: DesktopQuestionOption): boolean => option.label === approve);
  if (approvalOption === undefined) { return undefined; }
  const callId = getString(intent, 'callId') ?? '';
  const copy = desktopPlanReviewCopy(markdown);
  return {
    document: { callId: callId, title: copy.title || desktopPlanTitle(markdown),
      markdown: callId ? '' : markdown, reviewKey: callId ? undefined : requestId },
    questionId: question.id,
    question: question.prompt,
    approve: approve,
    approveDescription: approvalOption.detail,
    summary: copy.summary
  };
}

const APPLICATION_ACCESS_QUESTION = 'cua-app-access';
const SYSTEM_INPUT_QUESTION = 'cua-system-input';
const APPLICATION_ICON = new RegExp('^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$');

function applicationApprovalEntry(request: Object): Object | undefined {
  const questions = getArray(request, 'questions');
  if (questions === undefined || questions.length !== 1) { return undefined; }
  const entry = questions[0];
  const id = getString(entry, 'id');
  return (id === APPLICATION_ACCESS_QUESTION || id === SYSTEM_INPUT_QUESTION) &&
    getString(getRecord(entry, 'intent'), 'kind') === 'approval' ? entry : undefined;
}

function readApplicationApproval(entry: Object): DesktopApplicationApproval | undefined {
  const questionId = getString(entry, 'id') ?? '';
  const intent = getRecord(entry, 'intent');
  const approve = getString(intent, 'approve') ?? '';
  const reject = getString(intent, 'reject') ?? '';
  const always = getString(intent, 'always') ?? '';
  const options = (getArray(entry, 'options') ?? []).map((option: Object): string => getString(option, 'label') ?? '');
  if (!approve || !reject || approve === reject || getBoolean(entry, 'multiSelect') === true ||
    !options.includes(approve) || !options.includes(reject)) { return undefined; }
  const subject = getRecord(intent, 'subject');
  const icon = getString(subject, 'icon') ?? '';
  return {
    questionId: questionId, title: getString(entry, 'question') ?? '', detail: getString(entry, 'detail') ?? '',
    subject: getString(subject, 'name') ?? '', icon: icon.length <= 65536 && APPLICATION_ICON.test(icon) ? icon : '',
    warns: questionId === APPLICATION_ACCESS_QUESTION, approve: approve, reject: reject,
    always: always !== approve && always !== reject && options.includes(always) ? always : '',
    display: getRecord(intent, 'display')
  };
}

function approvalLocalizedText(display: Object | undefined, locale: string, fallback: string): string {
  const base = locale.split('-')[0].toLowerCase();
  return getString(display, locale) ?? getString(display, base) ?? getString(display, 'en') ?? fallback;
}

function applicationApprovalCopy(approval: DesktopApplicationApproval, locale: string): DesktopApplicationApprovalCopy {
  return {
    title: approvalLocalizedText(getRecord(approval.display, 'question'), locale, approval.title),
    detail: approval.detail ? approvalLocalizedText(getRecord(approval.display, 'detail'), locale, approval.detail) : '',
    allowLabel: approvalLocalizedText(getRecord(approval.display, 'approve'), locale, approval.approve)
  };
}

function preservesApplicationApproval(approval: DesktopApplicationApproval, answers: DesktopQuestionAnswer[]): boolean {
  if (answers.length !== 1) { return false; }
  const answer = answers[0];
  const label = answer.selected[0];
  return answer.id === approval.questionId && answer.selected.length === 1 && !answer.custom?.trim() &&
    (label === approval.approve || label === approval.reject || (!!approval.always && label === approval.always));
}

function questionsOf(value: Object): DesktopQuestion[] {
  const result: DesktopQuestion[] = [];
  for (const item of getArray(value, 'questions') ?? []) {
    const id = getString(item, 'id') ?? '';
    const prompt = getString(item, 'question') ?? '';
    if (!id || !prompt) {
      continue;
    }
    const options: DesktopQuestionOption[] = [];
    for (const option of getArray(item, 'options') ?? []) {
      const label = getString(option, 'label') ?? '';
      if (label) {
        options.push(desktopQuestionOption(label, getString(option, 'description') ?? ''));
      }
    }
    const intent = getRecord(item, 'intent');
    const display = getRecord(intent, 'display');
    const localizedPrompt = getRecord(display, 'question');
    const localizedDetail = getRecord(display, 'detail');
    result.push({
      id: id,
      prompt: getString(localizedPrompt, 'zh') ?? getString(localizedPrompt, 'en') ?? prompt,
      detail: getString(localizedDetail, 'zh') ?? getString(localizedDetail, 'en') ?? getString(item, 'detail') ?? '',
      header: getString(item, 'header') ?? '',
      options: options,
      multi: getBoolean(item, 'multiSelect') === true,
      custom: true
    });
  }
  return result;
}

export class DesktopInteractions {
  private readonly connection: Connection;
  private readonly actions: DesktopHostActions;
  private readonly onChange: (items: DesktopInteraction[]) => void;
  private readonly events: Map<string, DesktopInteraction>;
  private readonly questionStates: Map<string, DesktopQuestionState>;
  private readonly questionProjections: Map<string, DesktopQuestionProjection>;
  private readonly questionReceipts: Map<string, DesktopQuestionReceipt>;
  private readonly retainedClaims: Map<string, DesktopQuestionWaitClaim>;
  private readonly settling: Map<DesktopInteraction, () => void>;
  private readonly owner?: DesktopInteractions;
  private views?: Set<DesktopInteractions>;
  private drafts?: DesktopQuestionDrafts;
  private draftOrigin: string = '';
  private eventClientId: string = '';
  private locale: string = 'zh';
  private presentationSequence: number = 0;
  private selected: string = '';
  private readonly waitClaims = new Map<string, DesktopQuestionWaitClaim>();
  private questionFocus: string = '';
  private onSidebarPending?: (pending: Map<string, DesktopSidebarPending>) => void;
  private sidebarPending: Map<string, DesktopSidebarPending> = new Map<string, DesktopSidebarPending>();

  constructor(connection: Connection, actions: DesktopHostActions, onChange: (items: DesktopInteraction[]) => void,
    owner?: DesktopInteractions) {
    this.connection = connection;
    this.actions = actions;
    this.onChange = onChange;
    this.owner = owner;
    this.events = owner?.events ?? new Map<string, DesktopInteraction>();
    this.questionStates = owner?.questionStates ?? new Map<string, DesktopQuestionState>();
    this.questionProjections = owner?.questionProjections ?? new Map<string, DesktopQuestionProjection>();
    this.questionReceipts = owner?.questionReceipts ?? new Map<string, DesktopQuestionReceipt>();
    this.retainedClaims = owner?.retainedClaims ?? new Map<string, DesktopQuestionWaitClaim>();
    this.settling = owner?.settling ?? new Map<DesktopInteraction, () => void>();
  }

  observeSidebarPending(listener: (pending: Map<string, DesktopSidebarPending>) => void): void {
    this.onSidebarPending = listener;
  }

  bindQuestionDrafts(drafts: DesktopQuestionDrafts, origin: string): void {
    this.drafts = drafts;
    this.draftOrigin = origin;
  }

  setLocale(locale: string): void {
    if (locale === this.locale) { return; }
    this.locale = locale;
    this.publish();
  }

  createView(onChange: (items: DesktopInteraction[]) => void): DesktopInteractions {
    const owner = this.owner ?? this;
    const view = new DesktopInteractions(this.connection, this.actions, onChange, owner);
    const views = owner.views ?? new Set<DesktopInteractions>();
    views.add(view);
    owner.views = views;
    return view;
  }

  closeView(): void {
    this.releaseClaims();
    this.questionFocus = '';
    this.selected = '';
    if (this.owner?.views?.delete(this)) { this.owner.publish(); }
  }

  select(sessionId: string): void {
    if (sessionId !== this.selected) {
      this.questionFocus = '';
      this.releaseClaims();
      this.selected = sessionId;
      this.publish();
    }
  }

  startEvents(clientId: string): void {
    if (this.eventClientId !== clientId) { this.resetEvents(); }
    this.eventClientId = clientId;
  }

  private nextPresentationOrder(): number {
    const source = this.owner ?? this;
    return ++source.presentationSequence;
  }

  resetEvents(): void {
    this.eventClientId = '';
    this.questionFocus = '';
    this.views?.forEach((view: DesktopInteractions): void => { view.questionFocus = ''; });
    this.settling.forEach((release: () => void): void => { release(); });
    this.settling.clear();
    if (this.events.size === 0) { return; }
    this.questionReceipts.forEach((receipt: DesktopQuestionReceipt): void => {
      receipt.phase = 'resubmit';
      receipt.releaseSender();
    });
    this.events.clear();
    this.publish();
  }

  onEvent(frame: Object): void {
    if (!this.eventClientId) { return; }
    const type = getString(frame, 'type');
    const id = getString(frame, 'eventId') ?? '';
    if (!id) {
      return;
    }
    if (type === RemoteEventFrameType.CANCEL) {
      const row = this.events.get(id);
      const receipt = row === undefined ? undefined : this.pendingReceipt(row);
      if (receipt !== undefined) {
        receipt.carrierEnded = true;
        if (row !== undefined && this.hasContinuedQuestion(row)) { this.retireContinuedForeground(row); }
        this.publish();
        return;
      }
      if (row?.kind === 'question' && !row.callId) {
        this.forgetQuestion(this.questionKey(row), false);
      }
      if (row !== undefined) { this.releaseSettlement(row); }
      if (this.events.delete(id)) {
        this.publish();
      }
      return;
    }
    if (type !== RemoteEventFrameType.WATERFALL) {
      return;
    }
    if (this.events.has(id)) { return; }
    const name = getString(frame, 'event');
    const sessionId = getString(frame, 'agentId') ?? '';
    const request = getRecord(frame, 'request');
    if (!sessionId || request === undefined || (name !== WATERFALL_APPROVAL && name !== WATERFALL_QUESTION)) {
      this.send(id, 'next');
      return;
    }
    const approval = name === WATERFALL_APPROVAL;
    const applicationEntry = approval ? undefined : applicationApprovalEntry(request);
    const applicationApproval = applicationEntry === undefined ? undefined : readApplicationApproval(applicationEntry);
    const questions: DesktopQuestion[] = approval ? [] : questionsOf(request);
    if (!approval && (questions.length === 0 || (applicationEntry !== undefined && applicationApproval === undefined))) {
      this.send(id, 'next');
      return;
    }
    const planReview = approval ? undefined : planReviewOf(request, questions, id);
    if (planReview !== undefined || applicationApproval !== undefined) { questions[0].custom = false; }
    const wait = getRecord(request, 'wait');
    const displayReason = getRecord(request, 'displayReason');
    const row: DesktopInteraction = {
      id: id,
      sessionId: sessionId,
      callId: getString(wait, 'callId') ?? getString(request, 'callId') ?? '',
      kind: approval ? 'approval' : 'question',
      tool: getString(request, 'toolName') ?? '',
      reason: getString(request, 'reason') ?? '',
      displayReason: displayReason,
      questions: questions,
      continued: false,
      timed: getBoolean(wait, 'timed') === true,
      planReview: planReview,
      applicationApproval: applicationApproval
    };
    const projection = this.questionProjections.get(sessionId);
    if (!approval && row.callId && (projection?.settled.has(row.callId) || projection?.queued.has(row.callId))) { return; }
    row.presentationOrder = projection?.continued.find((other: DesktopInteraction): boolean =>
      !approval && other.callId === row.callId)?.presentationOrder ?? this.nextPresentationOrder();
    this.events.set(id, row);
    this.publish();
  }

  observeQuestions(sessionId: string, values: Object | undefined, sequence: number): void {
    if (sessionId !== this.selected) {
      return;
    }
    const projection = getRecord(values, 'userQuestions');
    const inbox = getField(values, 'inbox');
    if (projection === undefined && inbox === undefined) { return; }
    let state = this.questionProjections.get(sessionId);
    if (state === undefined) {
      state = { sequence: -1, inboxSequence: -1, continued: [], queued: new Set<string>(),
        active: new Set<string>(), settled: new Set<string>(),
        submissions: new Map<string, DesktopContinuedAnswer>() };
      this.questionProjections.set(sessionId, state);
    }
    const updateQuestions = projection !== undefined && sequence > state.sequence;
    const updateInbox = (inbox === null || getRecord(values, 'inbox') !== undefined) && sequence > state.inboxSequence;
    if (!updateQuestions && !updateInbox) { return; }
    if (updateQuestions) { this.readQuestionRows(sessionId, state, projection, sequence); }
    if (updateInbox) { this.readQuestionInbox(sessionId, state, inbox, sequence); }
    this.publish();
  }

  private readQuestionRows(sessionId: string, state: DesktopQuestionProjection, projection: Object | undefined,
    sequence: number): void {
    const rows: DesktopInteraction[] = [];
    const active = new Set<string>();
    state.settled = new Set<string>();
    for (const settled of getArray(projection, 'settled') ?? []) {
      const callId = getString(settled, 'callId') ?? '';
      if (callId) {
        state.settled.add(callId);
        this.finishQuestionReceipt(sessionId, callId);
        this.forgetQuestion(sessionId + '\u0000' + callId, true);
        this.finishContinuedAnswer(state, callId);
      }
    }
    for (const item of getArray(projection, 'active') ?? []) {
      const callId = getString(item, 'callId') ?? '';
      if (!callId) { continue; }
      active.add(callId);
      if (getString(item, 'state') !== 'continued') { continue; }
      const applicationEntry = applicationApprovalEntry(item);
      const applicationApproval = applicationEntry === undefined ? undefined : readApplicationApproval(applicationEntry);
      const questions = questionsOf(item);
      if (questions.length > 0 && (applicationEntry === undefined || applicationApproval !== undefined)) {
        if (applicationApproval !== undefined) { questions[0].custom = false; }
        const receipt = this.questionReceipts.get(sessionId + '\u0000' + callId);
        const foreground = Array.from(this.events.values()).find((row: DesktopInteraction): boolean =>
          row.kind === 'question' && row.sessionId === sessionId && row.callId === callId);
        const previous = state.continued.find((row: DesktopInteraction): boolean => row.callId === callId) ??
          receipt?.event ?? foreground;
        if (receipt !== undefined && receipt.phase !== 'resubmit') {
          this.removeReceiptEvent(receipt);
          receipt.phase = 'resubmit';
          receipt.releaseSender();
        }
        if (foreground !== undefined && (foreground.questionTimedOut || foreground.waitDelegated ||
            this.foregroundClaim(foreground)?.phase === 'closed')) {
          this.retireContinuedForeground(foreground);
        }
        rows.push({
          id: 'continued/' + callId, sessionId: sessionId, callId: callId, kind: 'question',
          tool: '', reason: '', questions: questions, continued: true, timed: false,
          applicationApproval: applicationApproval,
          presentationOrder: previous?.presentationOrder ?? this.nextPresentationOrder()
        });
      }
    }
    state.active.forEach((callId: string): void => {
      if (!active.has(callId) && !state.settled.has(callId)) {
        // The wait and the question projection arrive on independent streams.
        if (this.hasLiveForegroundWait(sessionId, callId)) {
          active.add(callId);
          return;
        }
        this.finishQuestionReceipt(sessionId, callId);
        this.forgetQuestion(sessionId + '\u0000' + callId, true);
      }
    });
    state.active = active;
    state.sequence = sequence;
    state.continued = rows;
    state.submissions.forEach((_submission: DesktopContinuedAnswer, callId: string): void => {
      if (!rows.some((row: DesktopInteraction): boolean => row.callId === callId)) {
        this.finishContinuedAnswer(state, callId);
      }
    });
  }

  private readQuestionInbox(sessionId: string, state: DesktopQuestionProjection, inbox: Object | undefined,
    sequence: number): void {
    const queued = new Set<string>();
    for (const lane of ['next-step', 'next-turn']) {
      for (const message of getArray(inbox, lane) ?? []) {
        const source = getRecord(message, 'source');
        const callId = getString(source, 'callId');
        if (callId && getString(source, 'kind') === 'user-question-reply') {
          queued.add(callId);
          this.finishQuestionReceipt(sessionId, callId);
          if (state.submissions.has(callId)) {
            const row = state.continued.find((question: DesktopInteraction): boolean => question.callId === callId);
            if (row !== undefined) { this.hideSubmittedQuestion(row); }
            this.finishContinuedAnswer(state, callId);
          }
        }
      }
    }
    for (const callId of state.queued) {
      if (queued.has(callId)) { continue; }
      const row = state.continued.find((question: DesktopInteraction): boolean => question.callId === callId);
      if (row === undefined) { continue; }
      const local = this.readQuestionState(row);
      if (local !== undefined) { local.submitted = false; }
      if (local?.hidden !== true) { row.presentationOrder = this.nextPresentationOrder(); }
    }
    state.queued = queued;
    state.inboxSequence = sequence;
  }

  private answerableQuestions(state: DesktopQuestionProjection | undefined): DesktopInteraction[] {
    if (state === undefined) { return []; }
    return state.continued.filter((row: DesktopInteraction): boolean => !state.queued.has(row.callId));
  }

  async approve(id: string, allow: boolean): Promise<ResourceStr> {
    const event = this.events.get(id);
    if (event?.kind !== 'approval' || event.sessionId !== this.selected) {
      return $r('app.string.desktop_interaction_approval_closed');
    }
    return this.settle(id, allow ? 'allowed-once' : 'rejected');
  }

  async approvePlanReview(id: string): Promise<ResourceStr> {
    const row = this.events.get(id);
    const review = row?.planReview;
    if (row === undefined || review === undefined || row.sessionId !== this.selected || row.reviewHidden) {
      return $r('app.string.desktop_interaction_plan_review_closed');
    }
    return this.answer(id, [{ id: review.questionId, selected: [review.approve] }]);
  }

  async dismissPlanReview(id: string): Promise<ResourceStr> {
    const row = this.events.get(id);
    if (row === undefined || row.planReview === undefined || row.sessionId !== this.selected || row.reviewHidden) {
      return $r('app.string.desktop_interaction_plan_review_closed');
    }
    if (this.settling.has(row) || this.pendingReceipt(row) !== undefined) { return $r('app.string.desktop_interaction_plan_review_submitting'); }
    if (row.callId.length > 0) {
      row.reviewHidden = true;
      this.publish();
      return '';
    }
    return this.rejectQuestion(id, 'ASK_CANCELLED', 'the user cancelled ask_user_question');
  }

  reopenPlanReview(id: string): void {
    const row = this.events.get(id);
    if (row?.planReview !== undefined && row.sessionId === this.selected && row.reviewHidden) {
      this.reopenQuestion(id);
    }
  }

  private questionKey(row: DesktopInteraction): string {
    return row.sessionId + '\u0000' + (row.callId || row.id);
  }

  private pendingReceipt(row: DesktopInteraction): DesktopQuestionReceipt | undefined {
    if (row.kind !== 'question' || !row.callId || row.continued) { return undefined; }
    const receipt = this.questionReceipts.get(this.questionKey(row));
    return receipt?.event === row && receipt.phase !== 'resubmit' ? receipt : undefined;
  }

  private hasContinuedQuestion(row: DesktopInteraction): boolean {
    return this.questionProjections.get(row.sessionId)?.continued.some((continued: DesktopInteraction): boolean =>
      continued.callId === row.callId) === true;
  }

  private hasLiveForegroundWait(sessionId: string, callId: string): boolean {
    return Array.from(this.events.values()).some((row: DesktopInteraction): boolean => {
      if (row.kind !== 'question' || row.sessionId !== sessionId || row.callId !== callId || !this.canKeepClaim(row)) {
        return false;
      }
      const claim = this.foregroundClaim(row);
      return claim?.stop !== undefined && claim.phase !== 'closed';
    });
  }

  private retireContinuedForeground(row: DesktopInteraction): void {
    if (this.events.get(row.id) !== row) { return; }
    const receipt = this.pendingReceipt(row);
    if (receipt !== undefined) {
      receipt.phase = 'resubmit';
      receipt.releaseSender();
    }
    this.releaseSettlement(row);
    this.events.delete(row.id);
  }

  private removeReceiptEvent(receipt: DesktopQuestionReceipt): void {
    if (this.events.get(receipt.event.id) === receipt.event) {
      this.events.delete(receipt.event.id);
    }
  }

  private finishQuestionReceipt(sessionId: string, callId: string): void {
    const key = sessionId + '\u0000' + callId;
    const receipt = this.questionReceipts.get(key);
    if (receipt !== undefined) {
      this.removeReceiptEvent(receipt);
      this.questionReceipts.delete(key);
      receipt.releaseSender();
    }
    this.events.forEach((row: DesktopInteraction, id: string): void => {
      if (row.kind === 'question' && row.sessionId === sessionId && row.callId === callId) {
        this.releaseSettlement(row);
        this.events.delete(id);
      }
    });
  }

  private readQuestionState(row: DesktopInteraction): DesktopQuestionState | undefined {
    const key = this.questionKey(row);
    const existing = this.questionStates.get(key);
    if (existing !== undefined || !row.callId) { return existing; }
    const owner = this.owner ?? this;
    const saved = owner.drafts?.get(owner.draftOrigin + '\u0000' + key);
    if (saved === undefined) { return undefined; }
    const state: DesktopQuestionState = { progress: saved.progress, held: saved.held, hidden: false };
    this.questionStates.set(key, state);
    return state;
  }

  private persistQuestion(row: DesktopInteraction, state: DesktopQuestionState): void {
    if (!row.callId) { return; }
    const owner = this.owner ?? this;
    owner.drafts?.put({ key: owner.draftOrigin + '\u0000' + this.questionKey(row),
      progress: state.progress, held: state.held });
  }

  private forgetQuestion(key: string, durable: boolean): void {
    this.questionStates.delete(key);
    const owner = this.owner ?? this;
    if (durable) { owner.drafts?.remove(owner.draftOrigin + '\u0000' + key); }
  }

  private questionRow(id: string): DesktopInteraction | undefined {
    const event = this.events.get(id) ?? this.answerableQuestions(this.questionProjections.get(this.selected))
      .find((row: DesktopInteraction): boolean => row.id === id);
    return event?.kind === 'question' && event.sessionId === this.selected ? event : undefined;
  }

  private questionState(row: DesktopInteraction): DesktopQuestionState {
    const existing = this.readQuestionState(row);
    if (existing !== undefined) { return existing; }
    const state: DesktopQuestionState = { held: false, hidden: false };
    this.questionStates.set(this.questionKey(row), state);
    return state;
  }

  private setQuestionDecisionError(row: DesktopInteraction, problem: ResourceStr): void {
    // A replacement waterfall may keep the same call ID. Keep forwarded decision errors on their own row.
    if (row.planReview !== undefined) {
      row.questionError = problem;
    } else if (row.applicationApproval !== undefined && !row.continued) {
      row.approvalError = problem;
    } else if (row.applicationApproval !== undefined || desktopIsOrdinaryQuestion(row)) {
      this.questionState(row).error = problem;
    }
  }

  private answeringContinued(row: DesktopInteraction): boolean {
    return row.continued && this.questionProjections.get(row.sessionId)?.submissions.has(row.callId) === true;
  }

  private hideSubmittedQuestion(row: DesktopInteraction): void {
    this.questionState(row).submitted = true;
    const key = this.questionKey(row);
    if (this.questionReceipts.get(key)?.phase === 'resubmit') { this.questionReceipts.delete(key); }
  }

  private finishContinuedAnswer(state: DesktopQuestionProjection, callId: string): void {
    const submission = state.submissions.get(callId);
    if (submission === undefined) { return; }
    state.submissions.delete(callId);
    submission.releaseSender();
  }

  saveQuestion(id: string, progress: DesktopQuestionProgress, engage: boolean): void {
    const row = this.questionRow(id);
    if (row === undefined || this.pendingReceipt(row) !== undefined || (this.settling.has(row) && !row.questionTimedOut) ||
      this.answeringContinued(row)) { return; }
    const state = this.questionState(row);
    state.progress = progress;
    const hadError = !!state.error;
    state.error = '';
    const startedHold = engage && row.timed && !row.questionTimedOut && !state.held;
    if (startedHold) { state.held = true; }
    this.persistQuestion(row, state);
    if (startedHold || hadError) { this.publish(); }
  }

  holdQuestion(id: string): void {
    const row = this.questionRow(id);
    if (row?.timed !== true || row.questionTimedOut) { return; }
    const state = this.questionState(row);
    if (state.held) { return; }
    state.held = true;
    this.persistQuestion(row, state);
    this.publish();
  }

  setQuestionFocus(id: string, focused: boolean): void {
    if (focused) {
      const row = this.events.get(id);
      if (id === this.questionFocus || row?.sessionId !== this.selected || !row.timed || !row.callId || row.questionTimedOut ||
        this.pendingReceipt(row) !== undefined) { return; }
      const state = this.readQuestionState(row);
      if (state?.held || state?.hidden) { return; }
      this.questionFocus = id;
    } else {
      if (this.questionFocus !== id) { return; }
      this.questionFocus = '';
    }
    this.publish();
  }

  async closeQuestion(id: string): Promise<ResourceStr> {
    const row = this.questionRow(id);
    if (row === undefined) { return $r('app.string.desktop_interaction_question_closed'); }
    if (row.applicationApproval !== undefined) { return $r('app.string.desktop_interaction_approval_pick_scope'); }
    if (this.pendingReceipt(row) !== undefined || (this.settling.has(row) && !row.questionTimedOut) ||
      this.answeringContinued(row)) { return $r('app.string.desktop_interaction_answer_submitting'); }
    if (row.callId) {
      this.questionState(row).hidden = true;
      if (this.questionFocus === id) { this.questionFocus = ''; }
      this.publish();
      return '';
    }
    return this.rejectQuestion(id, 'ASK_CANCELLED', 'the user cancelled ask_user_question', true);
  }

  reopenQuestion(id: string): void {
    const row = this.questionRow(id);
    if (row === undefined) { return; }
    if (this.pendingReceipt(row) === undefined && (!this.settling.has(row) || row.questionTimedOut) &&
      !this.answeringContinued(row)) {
      const state = this.questionState(row);
      state.hidden = false;
      state.submitted = false;
      row.reviewHidden = false;
    }
    // Equal-ranked cards share the composer. A tool-row reveal republishes that card last.
    row.presentationOrder = this.nextPresentationOrder();
    this.publish();
  }

  private rejectQuestion(id: string, code: string, message: string, clearDraft: boolean = false): Promise<ResourceStr> {
    const error: Record<string, Object> = { 'name': 'UserQuestionError', 'code': code, 'message': message };
    return this.settle(id, error, 'rejected', clearDraft);
  }

  async answer(id: string, answers: DesktopQuestionAnswer[]): Promise<ResourceStr> {
    const event = this.questionRow(id);
    if (event === undefined) {
      return $r('app.string.desktop_interaction_question_closed');
    }
    if (event.questionTimedOut) { return $r('app.string.desktop_interaction_submit_unavailable'); }
    const approval = event.applicationApproval;
    if (approval !== undefined && !preservesApplicationApproval(approval, answers)) {
      return $r('app.string.desktop_interaction_approval_decision_only');
    }
    const encoded: Record<string, Object> = { 'answers': answers };
    if (!event.continued) {
      // Only timed ask_user_question calls publish a correlated host projection.
      if (event.timed && event.callId) { return this.sendNamedAnswer(event, encoded); }
      this.holdQuestion(id);
      return this.settle(id, encoded, 'result', !event.callId);
    }
    return this.sendContinuedAnswer(event, encoded);
  }

  private async sendContinuedAnswer(event: DesktopInteraction, encoded: Object): Promise<ResourceStr> {
    const state = this.questionProjections.get(event.sessionId);
    if (state === undefined || state.submissions.has(event.callId)) { return $r('app.string.desktop_interaction_answer_submitting'); }
    const local = this.readQuestionState(event);
    if (local?.hidden === true || local?.submitted === true) { return $r('app.string.desktop_interaction_question_reopen'); }
    let releaseSender: () => void = (): void => {};
    const projected = new Promise<ResourceStr>((resolve: (value: ResourceStr) => void): void => {
      releaseSender = (): void => { resolve(''); };
    });
    const submission: DesktopContinuedAnswer = { releaseSender: releaseSender };
    state.submissions.set(event.callId, submission);
    this.setQuestionDecisionError(event, '');
    this.publish();
    const request = this.actions.call('userQuestions/answer', {
      'agentId': event.sessionId, 'callId': event.callId, 'answer': encoded
    }).then((rpc: RpcResult): ResourceStr => {
      if (state.submissions.get(event.callId) !== submission) { return ''; }
      if (!rpc.ok || rpc.value !== true) {
        const error = rpc.error?.message ?? $r('app.string.desktop_interaction_answer_unaccepted');
        this.setQuestionDecisionError(event, error);
        return error;
      }
      this.hideSubmittedQuestion(event);
      return '';
    });
    try {
      return await Promise.race<Promise<ResourceStr>[]>([request, projected]);
    } finally {
      if (state.submissions.get(event.callId) === submission) {
        this.finishContinuedAnswer(state, event.callId);
        this.publish();
      }
    }
  }

  private async sendNamedAnswer(event: DesktopInteraction, encoded: Object): Promise<ResourceStr> {
    if (this.pendingReceipt(event) !== undefined || this.settling.has(event)) { return $r('app.string.desktop_interaction_answer_submitting'); }
    if (this.foregroundClaim(event)?.phase !== 'ready') {
      return $r('app.string.desktop_interaction_submit_unavailable');
    }
    const key = this.questionKey(event);
    let releaseSender: () => void = (): void => {};
    const projected = new Promise<ResourceStr>((resolve: (value: ResourceStr) => void): void => {
      releaseSender = (): void => { resolve(''); };
    });
    const receipt: DesktopQuestionReceipt = { event: event, phase: 'sending', carrierEnded: false, claimEnded: false,
      releaseSender: releaseSender };
    this.questionReceipts.set(key, receipt);
    this.setQuestionDecisionError(event, '');
    this.holdQuestion(event.id);
    this.publish();
    const error = await Promise.race<Promise<ResourceStr>[]>([this.send(event.id, 'result', encoded), projected]);
    if (this.questionReceipts.get(key) === receipt && receipt.phase === 'sending') {
      if (error && !receipt.carrierEnded) {
        this.questionReceipts.delete(key);
        this.setQuestionDecisionError(event, error);
      } else {
        receipt.phase = error ? 'confirming' : 'sent';
      }
      this.publish();
    }
    return error;
  }

  private async settle(id: string, value: Object, kind: string = 'result', clearDraft: boolean = false): Promise<ResourceStr> {
    const event = this.events.get(id);
    if (event === undefined) { return $r('app.string.desktop_interaction_request_closed'); }
    if (this.settling.has(event)) { return $r('app.string.desktop_interaction_request_submitting'); }
    let releaseSender: () => void = (): void => {};
    const withdrawn = new Promise<ResourceStr>((resolve: (value: ResourceStr) => void): void => {
      releaseSender = (): void => { resolve(''); };
    });
    this.settling.set(event, releaseSender);
    if (event.kind === 'approval') { event.approvalError = ''; }
    if (!event.questionTimedOut) { this.setQuestionDecisionError(event, ''); }
    const presentOperation = event.kind === 'approval' || event.applicationApproval !== undefined ||
      event.planReview !== undefined || (desktopIsOrdinaryQuestion(event) && !event.questionTimedOut);
    if (presentOperation) { this.publish(); }
    const error = await Promise.race<Promise<ResourceStr>[]>([this.send(id, kind, value), withdrawn]);
    if (this.settling.get(event) !== releaseSender) { return ''; }
    this.settling.delete(event);
    const clean: boolean = typeof error === 'string' && error.length === 0;
    if (clean && !event.questionTimedOut && this.events.get(id) === event && this.events.delete(id)) {
      if (clearDraft) { this.forgetQuestion(this.questionKey(event), false); }
      this.publish();
    } else if (presentOperation && this.events.get(id) === event) {
      if (event.kind === 'approval') { event.approvalError = error; }
      this.setQuestionDecisionError(event, error);
      this.publish();
    }
    return error;
  }

  private releaseSettlement(event: DesktopInteraction): void {
    const release = this.settling.get(event);
    if (release !== undefined) {
      this.settling.delete(event);
      release();
    }
  }

  private async send(id: string, kind: string, value?: Object): Promise<ResourceStr> {
    const clientId = (this.owner ?? this).eventClientId;
    if (!clientId) {
      return $r('app.string.desktop_interaction_connection_lost');
    }
    const outcome: Record<string, Object> = { 'kind': kind };
    if (value !== undefined) {
      outcome[kind === 'rejected' ? 'error' : 'value'] = value;
    }
    const payload: Record<string, Object> = { 'clientId': clientId, 'eventId': id, 'outcome': outcome };
    const result = await this.connection.call(EVENTS_RESULT_ENDPOINT, payload);
    return result.ok ? '' : result.error?.message ?? $r('app.string.desktop_interaction_host_unconfirmed');
  }

  private publish(): void {
    if (this.owner !== undefined) { this.owner.publish(); return; }
    const all = Array.from(this.events.values());
    this.retainedClaims.forEach((claim: DesktopQuestionWaitClaim, id: string): void => {
      if (!this.keepRetainedClaim(claim.row)) {
        this.retainedClaims.delete(id);
        claim.stop?.();
      }
    });
    const claims = new Map<string, DesktopQuestionWaitClaim>();
    const focused = new Set<string>();
    this.reserveClaim(claims, focused);
    this.views?.forEach((view: DesktopInteractions): void => { view.reserveClaim(claims, focused); });
    this.syncClaim(all, claims, focused);
    this.views?.forEach((view: DesktopInteractions): void => { view.syncClaim(all, claims, focused); });
    this.publishView(all, claims);
    this.views?.forEach((view: DesktopInteractions): void => { view.publishView(all, claims); });
    this.publishSidebarPending(all);
  }

  private publishSidebarPending(items: DesktopInteraction[]): void {
    if (this.onSidebarPending === undefined) { return; }
    const pending = new Map<string, DesktopSidebarPending>();
    const record = (item: DesktopInteraction): void => {
      if (item.reviewHidden) { return; }
      if (item.kind === 'question') {
        const state = this.readQuestionState(item);
        if (state?.hidden || state?.submitted) { return; }
      }
      const kind = item.planReview !== undefined ? DesktopSidebarPending.PLAN_REVIEW :
        item.kind === 'question' ? DesktopSidebarPending.QUESTION : DesktopSidebarPending.APPROVAL;
      if (kind > (pending.get(item.sessionId) ?? 0)) { pending.set(item.sessionId, kind); }
    };
    items.forEach(record);
    this.questionProjections.forEach((state: DesktopQuestionProjection): void => {
      this.answerableQuestions(state).forEach(record);
    });
    if (this.sidebarPending.size === pending.size && Array.from(pending.keys()).every((id: string): boolean =>
      this.sidebarPending.get(id) === pending.get(id))) { return; }
    this.sidebarPending = pending;
    this.onSidebarPending(pending);
  }

  private reserveClaim(claims: Map<string, DesktopQuestionWaitClaim>, focused: Set<string>): void {
    if (this.questionFocus) { focused.add(this.questionFocus); }
    this.waitClaims.forEach((claim: DesktopQuestionWaitClaim, id: string): void => {
      if (this.events.get(id) === claim.row && this.canKeepClaim(claim.row)) { claims.set(id, claim); }
    });
  }

  private syncClaim(all: DesktopInteraction[], claims: Map<string, DesktopQuestionWaitClaim>, focused: Set<string>): void {
    this.waitClaims.forEach((claim: DesktopQuestionWaitClaim, id: string): void => {
      if (claims.get(id) !== claim) { this.releaseClaim(claim); }
    });
    for (const row of all) {
      if (row.sessionId !== this.selected || !row.timed || !row.callId || this.retainedClaims.has(row.id) ||
        !this.canKeepClaim(row)) { continue; }
      const existing = this.waitClaims.get(row.id);
      if (existing === undefined && (row.questionTimedOut || row.waitDelegated || claims.has(row.id))) { continue; }
      const claim: DesktopQuestionWaitClaim = existing ?? {
        row: row, phase: 'opening', deadline: 0, timer: -1, focused: false
      };
      if (existing === undefined) {
        this.waitClaims.set(row.id, claim);
        claims.set(row.id, claim);
      }
      const state = this.readQuestionState(row);
      if (state?.held) { this.clearCountdown(claim); }
      this.updateCountdownFocus(claim, !state?.held && !state?.hidden && focused.has(row.id));
      if (existing === undefined) { this.attachClaim(claim); }
    }
  }

  private foregroundClaim(row: DesktopInteraction): DesktopQuestionWaitClaim | undefined {
    const owner = this.owner ?? this;
    const retained = owner.retainedClaims.get(row.id);
    if (retained?.row === row) { return retained; }
    const root = owner.waitClaims.get(row.id);
    if (root?.row === row) { return root; }
    if (owner.views === undefined) { return undefined; }
    const view = Array.from(owner.views).find((candidate: DesktopInteractions): boolean =>
      candidate.waitClaims.get(row.id)?.row === row);
    return view?.waitClaims.get(row.id);
  }

  private canKeepClaim(row: DesktopInteraction): boolean {
    const receipt = this.pendingReceipt(row);
    return receipt === undefined || (!receipt.carrierEnded && !receipt.claimEnded);
  }

  private keepRetainedClaim(row: DesktopInteraction): boolean {
    return this.events.get(row.id) === row && this.canKeepClaim(row) &&
      (this.pendingReceipt(row) !== undefined || this.readQuestionState(row)?.held === true);
  }

  private publishView(all: DesktopInteraction[], claims: Map<string, DesktopQuestionWaitClaim>): void {
    const active = all.filter((row: DesktopInteraction): boolean => row.sessionId === this.selected);
    const continued = this.answerableQuestions(this.questionProjections.get(this.selected)).filter((row: DesktopInteraction): boolean =>
      !active.some((event: DesktopInteraction): boolean => event.callId === row.callId));
    const ordered = [...active, ...continued].sort((left: DesktopInteraction, right: DesktopInteraction): number =>
      (left.presentationOrder ?? 0) - (right.presentationOrder ?? 0));
    this.onChange(ordered.map((row: DesktopInteraction): DesktopInteraction => {
      if (row.kind === 'approval') {
        const reason = approvalLocalizedText(row.displayReason, (this.owner ?? this).locale, row.reason);
        return { id: row.id, sessionId: row.sessionId, callId: row.callId, tool: row.tool, reason: reason,
          kind: 'approval', questions: [], continued: false, timed: false, approvalSubmitting: this.settling.has(row),
          approvalError: row.approvalError };
      }
      if (row.kind !== 'question') { return row; }
      const state = this.readQuestionState(row);
      const claim = claims.get(row.id) ?? this.retainedClaims.get(row.id);
      const receipt = this.questionReceipts.get(this.questionKey(row));
      const localSettlement = (row.planReview !== undefined || desktopIsOrdinaryQuestion(row)) &&
        !row.questionTimedOut && this.settling.has(row);
      const phase = this.answeringContinued(row) || localSettlement ? 'sending' :
        row.continued ? (receipt?.phase === 'resubmit' ? receipt.phase : undefined) : this.pendingReceipt(row)?.phase;
      return { id: row.id, sessionId: row.sessionId, callId: row.callId, tool: row.tool, reason: row.reason,
        kind: row.kind, questions: row.questions, continued: row.continued, timed: row.timed,
        presentationOrder: row.presentationOrder,
        planReview: row.planReview, reviewHidden: row.reviewHidden, questionReceipt: phase,
        questionError: row.planReview === undefined ? state?.error : row.questionError,
        applicationApproval: row.applicationApproval, approvalSubmitting: this.settling.has(row),
        approvalError: row.applicationApproval === undefined ? undefined :
          row.continued ? state?.error : row.approvalError,
        applicationApprovalCopy: row.applicationApproval === undefined ? undefined :
          applicationApprovalCopy(row.applicationApproval, (this.owner ?? this).locale),
        questionProgress: state?.progress, questionHidden: state?.hidden === true || state?.submitted === true,
        questionHeld: state?.held, questionTimedOut: row.questionTimedOut,
        waitReady: claim?.phase === 'ready', waitDeadline: claim?.deadline, waitPausedMs: claim?.pausedMs };
    }));
  }

  private clearCountdown(claim: DesktopQuestionWaitClaim): void {
    clearTimeout(claim.timer);
    claim.timer = -1;
    claim.deadline = 0;
    claim.pausedMs = undefined;
  }

  private releaseClaims(): void {
    this.waitClaims.forEach((claim: DesktopQuestionWaitClaim): void => { this.releaseClaim(claim, true); });
  }

  private releaseClaim(claim: DesktopQuestionWaitClaim, retainWait: boolean = false): void {
    this.clearCountdown(claim);
    const row = claim.row;
    this.waitClaims.delete(row.id);
    if (retainWait && claim.stop !== undefined && this.keepRetainedClaim(row)) {
      this.retainedClaims.set(row.id, claim);
    } else {
      claim.stop?.();
    }
  }

  private updateCountdownFocus(claim: DesktopQuestionWaitClaim, focused: boolean): void {
    if (focused === claim.focused) { return; }
    claim.focused = focused;
    if (focused && claim.deadline > 0) {
      this.setCountdown(claim, Math.max(0, claim.deadline - Date.now()));
    } else if (!focused && claim.pausedMs !== undefined) {
      this.setCountdown(claim, claim.pausedMs);
    }
  }

  private setCountdown(claim: DesktopQuestionWaitClaim, remaining: number): void {
    this.clearCountdown(claim);
    if (claim.focused) {
      claim.pausedMs = remaining;
      return;
    }
    const row = claim.row;
    claim.deadline = Date.now() + remaining;
    claim.timer = setTimeout((): void => {
      if (this.events.get(row.id) !== row || this.waitClaims.get(row.id) !== claim || claim.focused ||
        row.questionTimedOut || this.readQuestionState(row)?.held === true) { return; }
      claim.phase = 'closed';
      row.questionTimedOut = true;
      this.clearCountdown(claim);
      this.rejectQuestion(row.id, 'ASK_TIMED_OUT', 'ask_user_question timed out before the user answered')
        .then((error: ResourceStr): void => {
          if (error && this.waitClaims.get(row.id) === claim) {
            claim.stop?.();
            claim.stop = undefined;
            this.publish();
          }
        });
      this.publish();
    }, remaining);
  }

  private attachClaim(claim: DesktopQuestionWaitClaim): void {
    const row = claim.row;
    const clientId = (this.owner ?? this).eventClientId;
    let receivedFrame = false;
    claim.stop = this.actions.watch('userQuestions/attachWait', { 'agentId': row.sessionId, 'callId': row.callId }, {
      onItem: (frame: Object): void => {
        receivedFrame = true;
        const remaining = getNumber(frame, 'remainingMs');
        if ((this.waitClaims.get(row.id) !== claim && this.retainedClaims.get(row.id) !== claim) ||
          this.events.get(row.id) !== row ||
          claim.phase !== 'opening' || remaining === undefined || !Number.isFinite(remaining)) { return; }
        claim.phase = 'ready';
        if (this.readQuestionState(row)?.held !== true) { this.setCountdown(claim, Math.max(0, remaining)); }
        this.publish();
      },
      onError: (): void => { this.endCountdown(claim); },
      onEnd: (): void => { this.endCountdown(claim, receivedFrame ? undefined : clientId); }
    });
  }

  private endCountdown(claim: DesktopQuestionWaitClaim, openingClient?: string): void {
    const row = claim.row;
    const retained = this.retainedClaims.get(row.id) === claim;
    if (this.waitClaims.get(row.id) !== claim && !retained) { return; }
    const delegate = claim.phase === 'opening' && !row.waitDelegated &&
      openingClient !== undefined && openingClient.length > 0 && this.events.get(row.id) === row &&
      (this.owner ?? this).eventClientId === openingClient;
    const receipt = this.pendingReceipt(row);
    if (receipt !== undefined) { receipt.claimEnded = true; }
    claim.phase = 'closed';
    claim.stop = undefined;
    this.clearCountdown(claim);
    if (delegate) {
      row.waitDelegated = true;
      this.send(row.id, 'next');
    }
    if (this.hasContinuedQuestion(row)) { this.retireContinuedForeground(row); }
    this.publish();
  }
}
