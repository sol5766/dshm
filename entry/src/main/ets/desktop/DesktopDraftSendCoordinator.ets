/**
 * Draft ↔ submit coordinator for the native desktop workbench (PLAN §3–§4).
 *
 * Pure state. This file owns no ArkUI, no RPC and no persistence: the page
 * injects the capability truth from `DesktopWorkspaceData` / `DesktopSessionRowAccess`
 * and performs the one `DesktopConversation.send` call that the coordinator asks for.
 *
 * Contract:
 * - The draft text itself continues to live in `DesktopComposerDraftStore`
 *   (keyed by canonical host origin + session id). This module never stores text.
 * - One intent at a time, scoped by `host + token`. A different target cancels the
 *   intent before anything can be submitted, so nothing is sent across targets.
 * - A submit is requested only while `blockReason()` is None; otherwise the intent
 *   stays Waiting and the page shows `DESKTOP_DRAFT_SEND_WAITING` with a cancel entry.
 * - A result that is not accepted keeps the intent (Unconfirmed) and the draft.
 *   Neither reconnecting nor a late capability change resubmits automatically; only
 *   another explicit user trigger does, reusing the same payload (and therefore the
 *   same `DesktopConversation` request id, whose reuse is signature-keyed).
 * - A refusal that happens before the RPC is dispatched (page busy, stale target,
 *   changed attachments) uses `abort()`, which drops the intent from any phase,
 *   Submitting included, and keeps the draft.
 * - A late/foreign "accepted" that does not belong to the submitting phase is ignored,
 *   so an old receipt cannot clear a newer draft.
 * - After a process restart no intent is restored; the store restores the draft only.
 */

import type { DesktopComposerDraft, DesktopDraftReference } from './DesktopDraftReferences';

// 稳定哨兵码（非展示文案）：DesktopWorkspace 用这三个导出常量做相等比较后映射到
// desktop_draft_notice_* 资源键（$r 随应用内语言切换），数据层不再硬编码中文。
export const DESKTOP_DRAFT_SEND_WAITING: string = 'draft-send-waiting';
export const DESKTOP_DRAFT_SEND_UNCONFIRMED: string = 'draft-send-unconfirmed';
export const DESKTOP_DRAFT_SEND_RESTORED: string = 'draft-send-restored';

/**
 * Composer target identity.
 * `host` is the canonical host origin the draft store is keyed by.
 * `token` is the page's own target identity and must stay stable while an unconfirmed
 * session is promoted to a host session id, so a waiting intent can be adopted.
 * `session` is empty until the host confirms a session for this target.
 */
export interface DesktopDraftSendTarget {
  host: string;
  token: string;
  session: string;
}

export const EMPTY_DESKTOP_DRAFT_SEND_TARGET: DesktopDraftSendTarget = { host: '', token: '', session: '' };

/**
 * Page state and host capability are separate. `linkUp` is the mux/event stream being
 * live; port listening on its own never satisfies it. `sessionSendable` mirrors
 * `sessionRowAccess.allows(session, SESSION_PROMPT_ENDPOINT)`.
 */
export interface DesktopDraftSendCapability {
  pageVisible: boolean;
  linkUp: boolean;
  authenticated: boolean;
  sessionSendable: boolean;
  /** The host grant stream has delivered its baseline; before that `sessionSendable` is merely unknown. */
  grantsReady: boolean;
}

export const IDLE_DESKTOP_DRAFT_SEND_CAPABILITY: DesktopDraftSendCapability = {
  pageVisible: false, linkUp: false, authenticated: false, sessionSendable: false, grantsReady: false
};

/** Capability is replaced wholesale on every update; a copy keeps no caller-owned object alive. */
export function desktopDraftSendCopyCapability(capability: DesktopDraftSendCapability): DesktopDraftSendCapability {
  return {
    pageVisible: capability.pageVisible, linkUp: capability.linkUp, authenticated: capability.authenticated,
    sessionSendable: capability.sessionSendable, grantsReady: capability.grantsReady
  };
}

export enum DesktopDraftSendPhase {
  Idle = 0,
  Waiting = 1,
  Submitting = 2,
  Unconfirmed = 3
}

/** What the page should do after a trigger, capability update or bind. */
export enum DesktopDraftSendDecision {
  /** Nothing to do; no call and no state change. */
  Ignore = 0,
  /** Intent is armed and not submittable yet: keep the draft, show the waiting notice. */
  Hold = 1,
  /** Submit exactly once through `DesktopConversation.send`. */
  Submit = 2,
  /** The user retried an unconfirmed payload: reuse the same payload (same request id). */
  Retry = 3,
  /** A submit is already in flight: ignore the click, do not call the host. */
  Busy = 4,
  /** A pending intent was dropped because the target changed or the user cancelled. */
  Cancel = 5
}

/** First reason a Waiting intent is not submittable. Order is stable for the page's copy. */
export enum DesktopDraftSendBlock {
  None = 0,
  PageInactive = 1,
  NotBound = 2,
  SessionUnconfirmed = 3,
  LinkDown = 4,
  Unauthenticated = 5,
  SessionAccessPending = 6,
  SessionForbidden = 7
}

interface DesktopDraftSendIntent {
  id: string;
  target: DesktopDraftSendTarget;
  draft: DesktopComposerDraft;
  attachmentIds: string[];
  phase: DesktopDraftSendPhase;
  revision: number;
  submits: number;
  createdAt: number;
  updatedAt: number;
}

/** Immutable view for the composer: notice text, cancel/retry entries and the frozen sent draft. */
export interface DesktopDraftSendView {
  phase: DesktopDraftSendPhase;
  decisionHint: DesktopDraftSendBlock;
  intentId: string;
  notice: string;
  canCancel: boolean;
  canRetry: boolean;
  revision: number;
  submits: number;
  sentDraft?: DesktopComposerDraft;
  sentAttachmentIds: string[];
}

export function desktopDraftSendCopyTarget(target: DesktopDraftSendTarget): DesktopDraftSendTarget {
  return { host: target.host, token: target.token, session: target.session };
}

/** Deep copy keeps the submitted version readable after the editor moves on. */
export function desktopDraftSendCopyDraft(draft: DesktopComposerDraft): DesktopComposerDraft {
  const references: DesktopDraftReference[] = [];
  for (const reference of draft.references) {
    references.push({ start: reference.start, end: reference.end, kind: reference.kind, label: reference.label });
  }
  return { text: draft.text, references: references, recalledSequence: draft.recalledSequence };
}

/** Same notion of "same draft" as `sameDesktopDraft`: text plus reference ranges, order included. */
export function desktopDraftSendSameDraft(left: DesktopComposerDraft, right: DesktopComposerDraft): boolean {
  if (left.text !== right.text || left.references.length !== right.references.length) { return false; }
  for (let index = 0; index < left.references.length; index++) {
    const one = left.references[index];
    const other = right.references[index];
    if (one.start !== other.start || one.end !== other.end || one.kind !== other.kind || one.label !== other.label) {
      return false;
    }
  }
  return true;
}

export function desktopDraftSendEmpty(draft: DesktopComposerDraft, attachmentIds: string[]): boolean {
  return draft.text.trim().length === 0 && attachmentIds.length === 0;
}

function sameIds(left: string[], right: string[]): boolean {
  if (left.length !== right.length) { return false; }
  for (let index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) { return false; }
  }
  return true;
}

export class DesktopDraftSendCoordinator {
  private readonly clock: () => number;
  private target: DesktopDraftSendTarget = desktopDraftSendCopyTarget(EMPTY_DESKTOP_DRAFT_SEND_TARGET);
  private capability: DesktopDraftSendCapability = desktopDraftSendCopyCapability(IDLE_DESKTOP_DRAFT_SEND_CAPABILITY);
  private intent?: DesktopDraftSendIntent;
  private restored: boolean = false;
  private sequence: number = 0;

  constructor(clock?: () => number) {
    this.clock = clock ?? ((): number => Date.now());
  }

  /**
   * Points the coordinator at the composer's current target.
   * A changed host or token drops any pending intent (returns Cancel) so the page can
   * keep the draft without ever submitting it to the previous target. A session id
   * arriving under the same token is an adoption, not a switch: a Waiting intent
   * continues with the same id and submits only if the intent is then ready.
   */
  bindTarget(next: DesktopDraftSendTarget): DesktopDraftSendDecision {
    const previous = this.target;
    if (next.host === previous.host && next.token === previous.token) {
      this.target = desktopDraftSendCopyTarget(next);
      const intent = this.intent;
      if (intent === undefined) { return DesktopDraftSendDecision.Ignore; }
      if (intent.target.session !== '' && next.session !== intent.target.session) {
        this.intent = undefined;
        this.restored = false;
        return DesktopDraftSendDecision.Cancel;
      }
      intent.target = desktopDraftSendCopyTarget(next);
      return this.advance();
    }
    const hadIntent = this.intent !== undefined;
    this.intent = undefined;
    this.restored = false;
    this.target = desktopDraftSendCopyTarget(next);
    return hadIntent ? DesktopDraftSendDecision.Cancel : DesktopDraftSendDecision.Ignore;
  }

  /** Reconciles the visible target against capability from that same page snapshot. */
  updateTarget(nextTarget: DesktopDraftSendTarget, nextCapability: DesktopDraftSendCapability): DesktopDraftSendDecision {
    this.capability = desktopDraftSendCopyCapability(nextCapability);
    return this.bindTarget(nextTarget);
  }

  /** Replaces the whole capability record; a Waiting intent submits as soon as it becomes ready. */
  setCapability(next: DesktopDraftSendCapability): DesktopDraftSendDecision {
    this.capability = desktopDraftSendCopyCapability(next);
    return this.advance();
  }

  /**
   * The user pressed send (or Enter). Returns the single action the page may take:
   * Submit / Retry once, Hold while not ready, Busy while in flight, Ignore for an
   * empty draft. Repeats of the same payload never start a second call.
   */
  trigger(draft: DesktopComposerDraft, attachmentIds: string[]): DesktopDraftSendDecision {
    if (!this.target.token) { return DesktopDraftSendDecision.Ignore; }
    const given = desktopDraftSendCopyDraft(draft);
    const ids: string[] = [];
    for (const id of attachmentIds) { if (id) { ids.push(id); } }
    if (desktopDraftSendEmpty(given, ids)) { return DesktopDraftSendDecision.Ignore; }
    const intent = this.intent;
    if (intent === undefined) {
      this.intent = this.newIntent(given, ids);
      return this.advance();
    }
    if (intent.target.host !== this.target.host || intent.target.token !== this.target.token) {
      // The page skipped bindTarget; never carry this intent to another target.
      this.intent = undefined;
      this.restored = false;
      return this.trigger(draft, attachmentIds);
    }
    this.alignSession(intent);
    const same = desktopDraftSendSameDraft(intent.draft, given) && sameIds(intent.attachmentIds, ids);
    this.restored = false;
    if (intent.phase === DesktopDraftSendPhase.Waiting) {
      if (!same) {
        intent.draft = given;
        intent.attachmentIds = ids;
        intent.revision = intent.revision + 1;
        intent.updatedAt = this.clock();
      }
      return this.advance();
    }
    if (intent.phase === DesktopDraftSendPhase.Submitting) {
      // Edited while in flight: the editor keeps that as a new draft; the in-flight
      // payload is already decided, so only the same intent may be in flight.
      return DesktopDraftSendDecision.Busy;
    }
    if (intent.phase === DesktopDraftSendPhase.Unconfirmed) {
      if (!same) {
        this.intent = this.newIntent(given, ids);
        return this.advance();
      }
      if (this.blockReason() !== DesktopDraftSendBlock.None) {
        // Still unreachable: hold the confirmed retry until the target is submittable again.
        intent.phase = DesktopDraftSendPhase.Waiting;
        intent.updatedAt = this.clock();
        return DesktopDraftSendDecision.Hold;
      }
      intent.phase = DesktopDraftSendPhase.Submitting;
      intent.submits = intent.submits + 1;
      intent.updatedAt = this.clock();
      return DesktopDraftSendDecision.Retry;
    }
    return DesktopDraftSendDecision.Ignore;
  }

  /**
   * The submit call finished. `accepted` comes from the host receipt
   * (`projectSessionPrompt(...).accepted`). Only an in-flight intent may settle;
   * an accepted result for any other phase is a stale receipt and must not clear a draft.
   */
  settle(accepted: boolean): DesktopDraftSendDecision {
    const intent = this.intent;
    if (intent === undefined || (intent.phase !== DesktopDraftSendPhase.Submitting &&
      !(accepted && intent.phase === DesktopDraftSendPhase.Unconfirmed))) {
      return DesktopDraftSendDecision.Ignore;
    }
    if (accepted) {
      this.intent = undefined;
      this.restored = false;
      return DesktopDraftSendDecision.Ignore;
    }
    intent.phase = DesktopDraftSendPhase.Unconfirmed;
    intent.updatedAt = this.clock();
    return DesktopDraftSendDecision.Hold;
  }

  /** The mux went away. An in-flight submit becomes unconfirmed; nothing is retried. */
  linkLost(): void {
    const lost = desktopDraftSendCopyCapability(this.capability);
    lost.linkUp = false;
    this.capability = lost;
    const intent = this.intent;
    if (intent !== undefined && intent.phase === DesktopDraftSendPhase.Submitting) {
      intent.phase = DesktopDraftSendPhase.Unconfirmed;
      intent.updatedAt = this.clock();
    }
  }

  /** The user cancelled the waiting send. Cancel is only legal while nothing is in flight. */
  cancel(): DesktopDraftSendDecision {
    const intent = this.intent;
    if (intent === undefined) { return DesktopDraftSendDecision.Ignore; }
    if (intent.phase === DesktopDraftSendPhase.Submitting) { return DesktopDraftSendDecision.Busy; }
    this.intent = undefined;
    this.restored = false;
    return DesktopDraftSendDecision.Cancel;
  }

  /**
   * The page refused to make the RPC at all, or decided before dispatching that
   * this attempt must not go out (session busy in the page, target/attachment
   * mismatch, a stale conversation body). Nothing reached the host, so no receipt
   * can be claimed: drop the intent and keep the draft, exactly like a cancel.
   * Unlike `cancel()` this is legal in every phase, including Submitting, so a
   * failed pre-flight can never leave an intent stuck in flight forever.
   */
  abort(): DesktopDraftSendDecision {
    const intent = this.intent;
    if (intent === undefined) { return DesktopDraftSendDecision.Ignore; }
    this.intent = undefined;
    this.restored = false;
    return DesktopDraftSendDecision.Cancel;
  }

  /**
   * Process restart: the store has restored a draft, but a previous pending send
   * must be reconfirmed by the user. Returns the restored notice (or '' when the
   * page decided not to surface it).
   */
  markRestoredDraft(): string {
    if (this.intent !== undefined) { return this.view().notice; }
    this.restored = true;
    return DESKTOP_DRAFT_SEND_RESTORED;
  }

  /** The frozen draft of the current intent; feed it to `chatAction(..., sentDraft)` for clearing. */
  sentDraft(): DesktopComposerDraft | undefined {
    const intent = this.intent;
    return intent === undefined ? undefined : desktopDraftSendCopyDraft(intent.draft);
  }

  sentAttachmentIds(): string[] {
    const intent = this.intent;
    if (intent === undefined) { return []; }
    const ids: string[] = [];
    for (const id of intent.attachmentIds) { ids.push(id); }
    return ids;
  }

  phase(): DesktopDraftSendPhase {
    return this.intent === undefined ? DesktopDraftSendPhase.Idle : this.intent.phase;
  }

  blockReason(): DesktopDraftSendBlock {
    const target = this.target;
    if (!this.capability.pageVisible) { return DesktopDraftSendBlock.PageInactive; }
    if (!target.token) { return DesktopDraftSendBlock.NotBound; }
    if (!target.session) { return DesktopDraftSendBlock.SessionUnconfirmed; }
    if (!this.capability.linkUp) { return DesktopDraftSendBlock.LinkDown; }
    if (!this.capability.grantsReady) { return DesktopDraftSendBlock.SessionAccessPending; }
    if (!this.capability.authenticated) { return DesktopDraftSendBlock.Unauthenticated; }
    if (!this.capability.sessionSendable) { return DesktopDraftSendBlock.SessionForbidden; }
    return DesktopDraftSendBlock.None;
  }

  view(): DesktopDraftSendView {
    const intent = this.intent;
    if (intent === undefined) {
      return { phase: DesktopDraftSendPhase.Idle, decisionHint: this.blockReason(), intentId: '', notice:
        this.restored ? DESKTOP_DRAFT_SEND_RESTORED : '', canCancel: false, canRetry: false, revision: 0, submits: 0,
        sentAttachmentIds: [] };
    }
    return {
      phase: intent.phase, decisionHint: this.blockReason(), intentId: intent.id,
      notice: intent.phase === DesktopDraftSendPhase.Waiting ? DESKTOP_DRAFT_SEND_WAITING :
        (intent.phase === DesktopDraftSendPhase.Unconfirmed ? DESKTOP_DRAFT_SEND_UNCONFIRMED : ''),
      canCancel: intent.phase === DesktopDraftSendPhase.Waiting ||
        intent.phase === DesktopDraftSendPhase.Unconfirmed,
      canRetry: intent.phase === DesktopDraftSendPhase.Unconfirmed,
      revision: intent.revision, submits: intent.submits,
      sentDraft: desktopDraftSendCopyDraft(intent.draft), sentAttachmentIds: this.sentAttachmentIds()
    };
  }

  private newIntent(draft: DesktopComposerDraft, attachmentIds: string[]): DesktopDraftSendIntent {
    this.sequence = this.sequence + 1;
    const now = this.clock();
    return {
      id: 'intent-' + this.sequence, target: desktopDraftSendCopyTarget(this.target), draft: draft,
      attachmentIds: attachmentIds, phase: DesktopDraftSendPhase.Waiting, revision: 1, submits: 0,
      createdAt: now, updatedAt: now
    };
  }

  /** A provisional (session-less) target adopts the first confirmed session under the same token. */
  private alignSession(intent: DesktopDraftSendIntent): void {
    if (intent.target.session || !this.target.session) { return; }
    intent.target = desktopDraftSendCopyTarget(this.target);
  }

  /** Waiting → Submitting exactly once, and only when every gate is open. */
  private advance(): DesktopDraftSendDecision {
    const intent = this.intent;
    if (intent === undefined || intent.phase !== DesktopDraftSendPhase.Waiting) {
      return DesktopDraftSendDecision.Ignore;
    }
    if (this.blockReason() !== DesktopDraftSendBlock.None) { return DesktopDraftSendDecision.Hold; }
    intent.phase = DesktopDraftSendPhase.Submitting;
    intent.submits = intent.submits + 1;
    intent.updatedAt = this.clock();
    return DesktopDraftSendDecision.Submit;
  }
}
