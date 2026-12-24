/*
 * One cold-read snapshot, adapted so the live workbench components can render it.
 *
 * The resume/direct snapshot is host-authoritative read-only state: it is not a
 * live session model and grants no authorization. This adapter only rewrites its
 * shape into the structures the real sidebar and the real conversation pane
 * already consume, so the workbench can mount on the first frame and keep its
 * component identity (and therefore its scroll position and focus) until the
 * host publishes its own snapshot.
 */
import { makeItem, Speaker, TrajectoryKind } from 'appstate';
import type { SessionListItem } from 'appstate';
import type { DesktopActionCard } from './DesktopActionCards';
import { emptyDesktopChatUsage } from './DesktopChatUsageModel';
import type { DesktopConversationSnapshot, DesktopTranscriptItem } from './DesktopConversation';
import { DEFAULT_DESKTOP_STOP_SEQUENCE_MS } from './DesktopStopSequence';
import { DEFAULT_DESKTOP_TRANSCRIPT_POLICY } from './DesktopTranscriptPresentation';
import type { DesktopTranscriptPolicy, DesktopTranscriptTurn } from './DesktopTranscriptPresentation';
import type { DesktopTraceRow } from './DesktopTrajectoryLog';
import type { DesktopWorkspaceResumeGroup, DesktopWorkspaceResumeMessage, DesktopWorkspaceResumeSession,
  DesktopWorkspaceResumeSnapshot } from './DesktopWorkspaceResumeModel';

/** Adapter over the resume snapshot: the same groups, indexed for row lookup. */
export interface DesktopWorkbenchSeed {
  origin: string;
  scope: string;
  sessionId: string;
  groups: DesktopWorkspaceResumeGroup[];
  messages: DesktopWorkspaceResumeMessage[];
  sessionIds: Set<string>;
}

/**
 * Seed policy keeps the few cold-read messages unfolded and ungrouped: there is
 * no turn boundary data behind them, so nothing may claim a completed turn.
 */
export const SEED_DESKTOP_TRANSCRIPT_POLICY: DesktopTranscriptPolicy = {
  displayMode: DEFAULT_DESKTOP_TRANSCRIPT_POLICY.displayMode,
  collapseTiming: DEFAULT_DESKTOP_TRANSCRIPT_POLICY.collapseTiming,
  foldedReplies: DEFAULT_DESKTOP_TRANSCRIPT_POLICY.foldedReplies,
  stepGrouping: 'none',
  liveProcessDetail: false,
  settledReasoningPreview: false,
  foldCompletedTurns: false
};

export function desktopWorkbenchSeed(snapshot: DesktopWorkspaceResumeSnapshot): DesktopWorkbenchSeed {
  const sessionIds = new Set<string>();
  for (const group of snapshot.groups) {
    for (const session of group.sessions) {
      // First occurrence wins, matching the resume reader's duplicate rejection.
      if (!sessionIds.has(session.id)) { sessionIds.add(session.id); }
    }
  }
  return {
    origin: snapshot.origin, scope: snapshot.scope, sessionId: snapshot.sessionId,
    groups: snapshot.groups, messages: snapshot.messages, sessionIds: sessionIds
  };
}

export function desktopWorkbenchSeedHasSession(seed: DesktopWorkbenchSeed, id: string): boolean {
  return id.length > 0 && seed.sessionIds.has(id);
}

export function desktopWorkbenchSeedGroup(seed: DesktopWorkbenchSeed, sessionId: string):
  DesktopWorkspaceResumeGroup | undefined {
  return seed.groups.find((group: DesktopWorkspaceResumeGroup): boolean =>
    group.sessions.some((session: DesktopWorkspaceResumeSession): boolean => session.id === sessionId));
}

export function desktopWorkbenchSeedTitle(seed: DesktopWorkbenchSeed, sessionId: string): string {
  for (const group of seed.groups) {
    const session = group.sessions.find((row: DesktopWorkspaceResumeSession): boolean => row.id === sessionId);
    if (session !== undefined) { return session.title; }
  }
  return '';
}

export function desktopWorkbenchSeedGroupTitle(seed: DesktopWorkbenchSeed, sessionId: string): string {
  return desktopWorkbenchSeedGroup(seed, sessionId)?.title ?? '';
}

/** Seed rows are real session rows without host timestamps or run state. */
export function desktopWorkbenchSeedSessionRow(session: DesktopWorkspaceResumeSession): SessionListItem {
  return {
    id: session.id, title: session.title, cwd: '', updatedAt: 0, createdAt: 0,
    running: false, blank: false, raw: '', parentSessionId: '', origin: ''
  };
}

function seedTranscript(sessionId: string, messages: DesktopWorkspaceResumeMessage[],
  loading: boolean): DesktopTranscriptItem[] {
  if (!sessionId || loading || messages.length === 0) { return []; }
  const items: DesktopTranscriptItem[] = [];
  for (let index: number = 0; index < messages.length; index++) {
    const row = messages[index];
    const message = makeItem(row.id, TrajectoryKind.MESSAGE, 0);
    message.body = row.text;
    message.speaker = row.user ? Speaker.USER : Speaker.ASSISTANT;
    items.push({ id: row.id, sequence: index, message: message });
  }
  return items;
}

function seedTurns(items: DesktopTranscriptItem[]): DesktopTranscriptTurn[] {
  if (items.length === 0) { return []; }
  const inputs: number[] = [];
  for (const item of items) {
    if (item.message?.speaker === Speaker.USER) { inputs.push(item.sequence); }
  }
  // A single open turn: no end sequence means no "completed" disclosure is invented.
  return [{
    turn: 0, startSequence: 0, endSequence: -1, startTime: -1, endTime: -1, endReason: '',
    inputSequences: inputs, latestStep: -1, assistantSequence: -1, answerSequence: -1
  }];
}

/**
 * A real desktop conversation snapshot for the seed session. Only the messages
 * that belong to `sessionId` are rendered; asking for any other row yields an
 * empty, loading-shaped body until the host answers that selection.
 */
export function desktopWorkbenchSeedConversation(seed: DesktopWorkbenchSeed, sessionId: string,
  workspaceTitle: string): DesktopConversationSnapshot {
  const own = sessionId.length > 0 && sessionId === seed.sessionId;
  const messages = own ? seed.messages : [];
  const items = seedTranscript(sessionId, messages, !own);
  return {
    sessionId: sessionId,
    coldPaint: true,
    workingDirectory: '',
    transcript: items,
    turnOutline: [],
    chatUsage: emptyDesktopChatUsage(),
    compactUsage: false,
    stopSequenceMs: DEFAULT_DESKTOP_STOP_SEQUENCE_MS,
    transcriptPolicy: SEED_DESKTOP_TRANSCRIPT_POLICY,
    transcriptTurns: seedTurns(items),
    submissionEchoes: [],
    loadTurnHistory: (_sequence: number, _requested: () => boolean): Promise<boolean> => Promise.resolve(false),
    readTrajectory: (): DesktopTraceRow[] => [],
    trajectoryRevision: 0,
    trajectoryHasEarlier: false,
    wasPartialHistory: false,
    historyPaging: false,
    historyError: '',
    partial: '',
    preparingTool: '',
    loading: !own,
    hasEarlier: false,
    running: false,
    runningPaused: false,
    runningHolding: false,
    continuationSequence: -1,
    historyLoaded: own,
    timelineLinkLost: false,
    timelineCommandOpen: 0,
    receivedTurn: 0,
    waitingForInput: false,
    models: [],
    modelsLoading: false,
    modelError: '',
    permissions: [],
    permission: '',
    permissionCatalogVersion: 0,
    permissionCatalogLoading: false,
    permissionCatalogError: '',
    error: '',
    commandLoading: false,
    commandError: '',
    skillsLoading: false,
    skillError: false,
    feedbackRows: [],
    actionCards: new Map<number, DesktopActionCard>(),
    teamModelReady: false,
    teamModelUsed: false,
    queue: [],
    busyEnterSteers: false,
    subagents: []
  };
}
