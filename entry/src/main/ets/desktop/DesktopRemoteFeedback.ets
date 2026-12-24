export enum DesktopRemoteFeedbackLane { Link, Pairing }

export enum DesktopRemoteFeedbackOutcome { Copied, CopyFailed, Approved, Denied, Unavailable, PairingFailed }

type DesktopRemoteFeedbackListener = (lane: DesktopRemoteFeedbackLane, outcome?: DesktopRemoteFeedbackOutcome) => void;
type DesktopRemoteNoticesListener = (notices: DesktopRemoteFeedbackNotice[]) => void;

/** Function values keep the owner binding when a V1 @Prop copies the settings facade. */
export interface DesktopRemoteFeedbackAccess {
  observe: (listener: DesktopRemoteFeedbackListener) => () => void;
  observeNotices: (listener: DesktopRemoteNoticesListener) => () => void;
  busy: (lane: DesktopRemoteFeedbackLane) => boolean;
  current: (lane: DesktopRemoteFeedbackLane, ticket: number) => boolean;
  begin: (lane: DesktopRemoteFeedbackLane) => number | undefined;
  complete: (lane: DesktopRemoteFeedbackLane, ticket: number, outcome: DesktopRemoteFeedbackOutcome) => void;
  invalidate: (lane: DesktopRemoteFeedbackLane) => void;
  clearNotice: (lane: DesktopRemoteFeedbackLane) => void;
}

export const DESKTOP_REMOTE_FEEDBACK_HOLD_MS: number = 3000;
export const DESKTOP_REMOTE_FEEDBACK_FADE_MS: number = 1000;

export interface DesktopRemoteFeedbackNotice {
  ticket: number;
  outcome: DesktopRemoteFeedbackOutcome;
  fadeAt: number;
  fading: boolean;
}

interface DesktopRemoteFeedbackDisplay {
  notice: DesktopRemoteFeedbackNotice;
  fade: number;
  dismiss: number;
}

/** Coordinates explicit operations across visits with the same workbench host owner. */
export class DesktopRemoteFeedback {
  private readonly pending = new Map<DesktopRemoteFeedbackLane, number>();
  private readonly listeners = new Set<DesktopRemoteFeedbackListener>();
  private readonly displayed = new Map<DesktopRemoteFeedbackLane, DesktopRemoteFeedbackDisplay>();
  private readonly renderers = new Set<DesktopRemoteNoticesListener>();
  private sequence: number = 0;
  private active: boolean = true;

  observe(listener: DesktopRemoteFeedbackListener): () => void {
    if (this.active) { this.listeners.add(listener); }
    return (): void => { this.listeners.delete(listener); };
  }

  observeNotices(listener: DesktopRemoteNoticesListener): () => void {
    if (this.active) { this.renderers.add(listener); }
    listener(this.notices());
    return (): void => { this.renderers.delete(listener); };
  }

  busy(lane: DesktopRemoteFeedbackLane): boolean { return this.pending.has(lane); }

  current(lane: DesktopRemoteFeedbackLane, ticket: number): boolean { return this.pending.get(lane) === ticket; }

  begin(lane: DesktopRemoteFeedbackLane): number | undefined {
    if (!this.active || this.busy(lane)) { return undefined; }
    const ticket = ++this.sequence;
    this.pending.set(lane, ticket);
    this.clearNotice(lane);
    return ticket;
  }

  complete(lane: DesktopRemoteFeedbackLane, ticket: number, outcome: DesktopRemoteFeedbackOutcome): void {
    if (!this.current(lane, ticket)) { return; }
    this.pending.delete(lane);
    this.show(lane, ticket, outcome);
    this.publish(lane, outcome);
  }

  invalidate(lane: DesktopRemoteFeedbackLane): void {
    this.pending.delete(lane);
    this.clearNotice(lane);
  }

  clearNotice(lane: DesktopRemoteFeedbackLane): void {
    this.remove(lane);
    this.publish(lane);
  }

  dispose(): void {
    this.active = false;
    this.invalidate(DesktopRemoteFeedbackLane.Link);
    this.invalidate(DesktopRemoteFeedbackLane.Pairing);
    this.listeners.clear();
    this.renderers.clear();
  }

  private publish(lane: DesktopRemoteFeedbackLane, outcome?: DesktopRemoteFeedbackOutcome): void {
    this.listeners.forEach((listener: DesktopRemoteFeedbackListener): void => { listener(lane, outcome); });
  }

  private notices(): DesktopRemoteFeedbackNotice[] {
    return Array.from(this.displayed.values()).map((entry: DesktopRemoteFeedbackDisplay): DesktopRemoteFeedbackNotice =>
      entry.notice);
  }

  private publishNotices(): void {
    const notices = this.notices();
    this.renderers.forEach((listener: DesktopRemoteNoticesListener): void => { listener(notices); });
  }

  private show(lane: DesktopRemoteFeedbackLane, ticket: number, outcome: DesktopRemoteFeedbackOutcome): void {
    const fadeAt = Date.now() + DESKTOP_REMOTE_FEEDBACK_HOLD_MS;
    const notice: DesktopRemoteFeedbackNotice = { ticket: ticket, outcome: outcome, fadeAt: fadeAt, fading: false };
    const entry: DesktopRemoteFeedbackDisplay = {
      notice: notice,
      fade: setTimeout((): void => {
        const current = this.displayed.get(lane);
        if (current?.notice.ticket !== ticket) { return; }
        current.notice = { ticket: ticket, outcome: outcome, fadeAt: fadeAt, fading: true };
        this.publishNotices();
      }, DESKTOP_REMOTE_FEEDBACK_HOLD_MS),
      dismiss: setTimeout((): void => {
        if (this.displayed.get(lane)?.notice.ticket === ticket) { this.remove(lane); }
      }, DESKTOP_REMOTE_FEEDBACK_HOLD_MS + DESKTOP_REMOTE_FEEDBACK_FADE_MS)
    };
    this.displayed.set(lane, entry);
    this.publishNotices();
  }

  private remove(lane: DesktopRemoteFeedbackLane): void {
    const shown = this.displayed.get(lane);
    if (shown === undefined) { return; }
    clearTimeout(shown.fade);
    clearTimeout(shown.dismiss);
    this.displayed.delete(lane);
    this.publishNotices();
  }
}

export function bindDesktopRemoteFeedback(owner: DesktopRemoteFeedback): DesktopRemoteFeedbackAccess {
  return {
    observe: (listener: DesktopRemoteFeedbackListener): () => void => owner.observe(listener),
    observeNotices: (listener: DesktopRemoteNoticesListener): () => void => owner.observeNotices(listener),
    busy: (lane: DesktopRemoteFeedbackLane): boolean => owner.busy(lane),
    current: (lane: DesktopRemoteFeedbackLane, ticket: number): boolean => owner.current(lane, ticket),
    begin: (lane: DesktopRemoteFeedbackLane): number | undefined => owner.begin(lane),
    complete: (lane: DesktopRemoteFeedbackLane, ticket: number, outcome: DesktopRemoteFeedbackOutcome): void => {
      owner.complete(lane, ticket, outcome);
    },
    invalidate: (lane: DesktopRemoteFeedbackLane): void => { owner.invalidate(lane); },
    clearNotice: (lane: DesktopRemoteFeedbackLane): void => { owner.clearNotice(lane); }
  };
}
