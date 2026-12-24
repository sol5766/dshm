import { DEFAULT_DESKTOP_TRANSCRIPT_POLICY, readDesktopTranscriptPolicy } from './DesktopTranscriptPresentation';
import { common } from '@kit.AbilityKit';
import { OPEN_LINK_CTX_KEY } from 'platform';
import type { DesktopQuestionDrafts } from './DesktopQuestionDrafts';
import type { DesktopTranscriptPolicy } from './DesktopTranscriptPresentation';
import { projectSessionCreate, projectSessionList, projectSessionPrompt, PromptMode, promptPayload, sessionCreatePayload,
  sessionListEndpoint, sessionListPayload, textPart } from 'appstate';
import type { SessionListItem } from 'appstate';
import { Connection, ConnectionState, getArray, getBoolean, getNumber, getRecord, getString, randomUuid, toStringArray
} from 'connection';
import type { ChatImportClient, ChatImportFile, EventSink, HostFacts, RpcCancellation, RpcResult, StreamSink } from 'connection';
import { AGENT_PRESETS_SELECT_ENDPOINT, argsFor, EVENT_COMMANDS_CHANGE, EVENT_CREDENTIALS_RECORD_UPDATED,
  EVENT_CREDENTIALS_REFERENCE_UPDATED, EVENT_GOAL_ACTIVATION_CHANGED, EVENT_LLM_ADAPTERS_UPDATED,
  EVENT_LLM_MODELS_UPDATED,
  EVENT_PERMISSION_CATALOG_CHANGED, EVENT_PLUGIN_MANAGER_CHANGED, EVENT_SESSION_STATUS,
  EVENT_SETTINGS_DOCUMENT_UPDATED,
  PLUGIN_INVENTORY_ENDPOINT, PROJECTION_AGENT_PRESET, SESSION_CREATE_ENDPOINT, SESSION_FORK_ENDPOINT, SESSION_PROMPT_ENDPOINT, SETTINGS_DESCRIBE_ENDPOINT,
  SETTINGS_MUTATE_ENDPOINT,
  WORKSPACE_FOLLOW_ENDPOINT } from 'dshcompat';
import { DesktopHostActions, desktopHostProblem } from './DesktopHostActions';
import { DEFAULT_DESKTOP_STOP_SEQUENCE_MS, DESKTOP_STOP_SHORTCUTS_NS, desktopStopSequenceMs } from './DesktopStopSequence';
import { DesktopPluginInstall } from './DesktopPluginInstall';
import { DesktopPluginMaintenance } from './DesktopPluginMaintenance';
import { DesktopConnectorAccounts } from './DesktopConnectorAccounts';
import { DesktopCordisRuntime } from './DesktopCordisRuntime';
import { DESKTOP_THEME_NS, desktopFontSizeOperations, desktopThemeFrom } from './DesktopTheme';
import type { DesktopTheme } from './DesktopTheme';
import { DesktopAccountNotices } from './DesktopAccountNotices';
import { DESKTOP_ACCOUNT_ONBOARDING_NS, DesktopAccountOnboardingState } from './DesktopAccountOnboardingState';
import type { DesktopOnboardingView } from './DesktopAccountOnboardingState';
import { DESKTOP_CODING_TOOLS_NS, DesktopCodingTools } from './DesktopCodingTools';
import { DESKTOP_PRESET_SETTINGS_NS } from './DesktopPresetDefaults';
import { DESKTOP_PERMISSION_SETTINGS_NS, DESKTOP_RECOMMENDATIONS_SETTINGS_NS,
  DESKTOP_PREVIEW_SETTINGS_NS, DESKTOP_SESSION_LOG_SETTINGS_NS } from './DesktopGeneralHostPreferences';
import type { DesktopCodingToolsSnapshot } from './DesktopCodingTools';
import { desktopAccountLocale } from './DesktopAccountClient';
import { DESKTOP_COT_TRANSLATION_BUNDLE, DESKTOP_COT_TRANSLATION_NS } from './DesktopCotTranslationSettingsModel';
import type { DesktopAccountNotice } from './DesktopAccountNotices';
import { DesktopInteractions } from './DesktopInteractions';
import type { DesktopInteraction } from './DesktopInteractions';
import { DesktopConversation } from './DesktopConversation';
import type { DesktopConversationSnapshot } from './DesktopConversation';
import { desktopForkTitle } from './DesktopReplyTimeline';
import { DesktopSessionReading } from './DesktopSessionReading';
import type { DesktopUnreadSession } from './DesktopSessionReading';
import { desktopInsertWorkspaceBefore } from './DesktopSessionOrder';
import type { DesktopSidebarPending } from './DesktopSidebarStatus';
import { DesktopQuotaNoticeModel } from './DesktopQuotaNoticeModel';
import type { DesktopQuotaNotice } from './DesktopQuotaNoticeModel';
import { DesktopTerminalRetentions } from './DesktopTerminalRetentions';
import { DesktopTerminalClosures } from './DesktopTerminalClosures';
import { DesktopTerminalRosters } from './DesktopTerminalRosters';
import { DEFAULT_DESKTOP_TIMELINE_PREFERENCES, DESKTOP_TIMELINE_NS, desktopTimelinePreferences } from './DesktopTimelinePreferences';
import type { DesktopTimelinePreferences } from './DesktopTimelinePreferences';
import { DesktopTimelineDiscussionDrafts } from './DesktopTimelineDiscussionDrafts';
import { DesktopScheduleCatalog } from './DesktopScheduleCatalog';

export interface DesktopForkResult {
  id: string;
  problem: string;
}

export interface DesktopSessionCreation {
  id: string;
  problem: string;
}

export interface DesktopWorkspaceCreation {
  id: string;
  problem: string;
}

const UNAVAILABLE_PRESETS: string[] = ['agent-preset/not-found', 'agent-preset/invalid'];

/**
 * 模型层无 UI 上下文：经 EntryAbility 存入 AppStorage 的应用上下文读取任务专用文案资源（跟随系统/应用语言），
 * 与 DesktopConversation.desktopChatText 同口径；R15 LOC15-06 数据层错误/哨兵资源化。
 */
function desktopWorkspaceDataText(key: Resource): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return '';
}

export interface DesktopWorkspaceRow {
  id: string;
  path: string;
  title: string;
  createdAt: string;
  sessionIds: string[];
}

export interface DesktopWorkspaceSnapshot {
  workspaces: DesktopWorkspaceRow[];
  sessions: SessionListItem[];
  unlistedRunning: string[];
  archivedIds: string[];
  pinned: string[];
  ready: boolean;
  error: string;
}

export interface DesktopDockConversation {
  conversation: DesktopConversation;
  interactions: DesktopInteractions;
  close: () => void;
}

export enum DesktopAccountSessionNotice {
  SESSION_EXPIRED = 'session-expired',
  MODEL_SIGN_IN_REQUIRED = 'model-sign-in-required'
}

function workspaceFromHost(raw: Object): DesktopWorkspaceRow | undefined {
  const id: string = getString(raw, 'workspaceId') ?? '';
  if (id.length === 0) {
    return undefined;
  }
  return {
    id: id,
    path: getString(raw, 'path') ?? '',
    title: getString(raw, 'title') ?? '',
    createdAt: getString(raw, 'createdAt') ?? '',
    sessionIds: toStringArray(getArray(raw, 'sessionIds') ?? [])
  };
}

export class DesktopWorkspaceData {
  onPluginManagerChanged: () => void = (): void => {};
  private readonly questionDrafts?: DesktopQuestionDrafts;
  private readonly connection: Connection = new Connection();
  readonly conversation: DesktopConversation;
  readonly interactions: DesktopInteractions;
  readonly actions: DesktopHostActions = new DesktopHostActions(this.connection);
  readonly terminalRetentions: DesktopTerminalRetentions = new DesktopTerminalRetentions(this.actions);
  readonly terminalClosures: DesktopTerminalClosures = new DesktopTerminalClosures(this.actions);
  readonly terminalRosters: DesktopTerminalRosters = new DesktopTerminalRosters(this.actions);
  readonly timelineDrafts = new DesktopTimelineDiscussionDrafts();
  readonly scheduleCatalog = new DesktopScheduleCatalog(this.actions);
  readonly pluginInstall: DesktopPluginInstall = new DesktopPluginInstall(this.actions);
  readonly pluginMaintenance: DesktopPluginMaintenance = new DesktopPluginMaintenance(this.actions);
  readonly cordis: DesktopCordisRuntime = new DesktopCordisRuntime(this.actions);
  readonly connectorAccounts: DesktopConnectorAccounts;
  readonly reading: DesktopSessionReading;
  readonly accountNotices: DesktopAccountNotices;
  readonly onboarding: DesktopAccountOnboardingState;
  readonly codingTools: DesktopCodingTools;
  private readonly listener: (snapshot: DesktopWorkspaceSnapshot) => void;
  private readonly afterFrame: (run: () => void) => void;
  private readonly onTheme: (theme: DesktopTheme) => void;
  private readonly onSessionMenuLanguage: (language: string) => void;
  private readonly onTimelinePreferences: (value: DesktopTimelinePreferences) => void;
  private timelinePreferences?: DesktopTimelinePreferences;
  private readonly quota = new DesktopQuotaNoticeModel();
  private readonly onQuotaNotice: (notice?: DesktopQuotaNotice) => void;
  private readonly onAccountSessionNotice: (owner: DesktopWorkspaceData, notice: DesktopAccountSessionNotice) => void;
  private readonly onLiveTurnEnd = (sessionId: string, frame: Object): void => {
    if (this.active && this.quota.observe(sessionId, frame, true)) { this.onQuotaNotice(this.quota.snapshot()); }
  };
  private accountWatchScheduled: boolean = false;
  private accountWatchEnabled: boolean = false;
  private accountLocalePreference: string = 'system';
  private readonly initializedLoginAttempts = new Set<string>();
  private active: boolean = true;
  private linkReady: boolean = false;
  private readonly linkListeners = new Set<(ready: boolean) => void>();
  private workspaceReady: boolean = false;
  private sessionsReady: boolean = false;
  private sessionRefreshWaiters: (() => void)[] = [];
  private refreshingSessions: boolean = false;
  private workspaceError: string = '';
  private sessionError: string = '';
  private workspaces: DesktopWorkspaceRow[] = [];
  private workspaceOrderRevision: number = 0;
  private sessions: SessionListItem[] = [];
  private readonly unlistedRunning: Set<string> = new Set<string>();
  private archivedIds: Set<string> = new Set<string>();
  private pinnedIds: string[] = [];
  private stopWorkspace?: () => void;
  private dockConversations?: Set<DesktopDockConversation>;
  private busyEnterSteers: boolean = false;
  private compactUsage: boolean = false;
  private stopSequenceMs: number = DEFAULT_DESKTOP_STOP_SEQUENCE_MS;
  private transcriptPolicy: DesktopTranscriptPolicy = DEFAULT_DESKTOP_TRANSCRIPT_POLICY;
  private browserInDock: boolean = true;

  opensLinksInDock(): boolean { return this.browserInDock; }

  /** The mux and its event stream are live, so every remote stream can be opened now. */
  linkAvailable(): boolean { return this.linkReady; }
  matchesDirectoryConnection(launch: string): boolean {
    return this.active && this.linkReady && this.connection.isSameAuthenticatedTarget(launch);
  }

  // A later authentication on the same URL cannot inherit an open file or a confirmed destination.
  bindChatImport(launch: string, cancel: RpcCancellation, revoke: () => void): boolean {
    const generation = this.connection.getAuthenticatedReadGeneration();
    if (!generation || !this.matchesDirectoryConnection(launch) || generation.cancelled || cancel.cancelled) {
      return false;
    }
    const unwatch = generation.watch(revoke);
    cancel.watch(unwatch);
    return true;
  }

  importChatArchive(launch: string, workspaceId: string, file: ChatImportFile, cancel: RpcCancellation,
    progress: (sent: number) => void, line: (text: string) => boolean): Promise<RpcResult> {
    return this.connection.importChatArchive(launch, workspaceId, file, file.bytes, cancel, progress, line);
  }

  importChatAccount(launch: string, workspaceId: string, client: ChatImportClient,
    cancel: RpcCancellation, line: (text: string) => boolean): Promise<RpcResult> {
    return this.connection.importChatAccount(launch, workspaceId, client, cancel, line);
  }

  securityCenterAvailable(launch: string, cancel: RpcCancellation): Promise<boolean> {
    return this.matchesDirectoryConnection(launch) ?
      this.connection.securityCenterAvailable(launch, cancel) : Promise.resolve(false);
  }

  hasAuthenticatedResumeSession(): boolean {
    return this.active && this.connection.getAuthenticatedReadGeneration() !== undefined;
  }

  /** Follow mux availability; the listener is told the current value immediately. */
  watchLink(listener: (ready: boolean) => void): () => void {
    this.linkListeners.add(listener);
    listener(this.linkReady);
    return (): void => { this.linkListeners.delete(listener); };
  }

  private setLink(ready: boolean): void {
    if (this.linkReady === ready) { return; }
    this.linkReady = ready;
    for (const listener of Array.from(this.linkListeners)) { listener(ready); }
  }

  constructor(listener: (snapshot: DesktopWorkspaceSnapshot) => void,
    onConversation: (snapshot: DesktopConversationSnapshot) => void,
    onInteractions: (items: DesktopInteraction[]) => void,
    onReading: (items: DesktopUnreadSession[], ready: boolean) => void, afterFrame: (run: () => void) => void,
    onSidebarPending: (pending: Map<string, DesktopSidebarPending>) => void,
    onAccountNotices: (notices: DesktopAccountNotice[]) => void, onTheme: (theme: DesktopTheme) => void,
    openConnectorLink: (link: string) => Promise<boolean>, onConnectorNotice: (message: ResourceStr) => void,
    onQuotaNotice: (notice?: DesktopQuotaNotice) => void,
    onTimelinePreferences: (value: DesktopTimelinePreferences) => void,
    onOnboarding: (view: DesktopOnboardingView) => void,
    onCodingTools: (value: DesktopCodingToolsSnapshot) => void,
    onSessionMenuLanguage: (language: string) => void,
    onAccountSessionNotice: (owner: DesktopWorkspaceData, notice: DesktopAccountSessionNotice) => void,
    questionDrafts?: DesktopQuestionDrafts) {
    this.listener = listener;
    this.afterFrame = afterFrame;
    this.onTheme = onTheme;
    this.onSessionMenuLanguage = onSessionMenuLanguage;
    this.onQuotaNotice = onQuotaNotice;
    this.onAccountSessionNotice = onAccountSessionNotice;
    this.onTimelinePreferences = onTimelinePreferences;
    this.questionDrafts = questionDrafts;
    this.connectorAccounts = new DesktopConnectorAccounts(this.actions, openConnectorLink, onConnectorNotice);
    this.onboarding = new DesktopAccountOnboardingState(this.actions, onOnboarding,
      (): Promise<void> => this.readConversationPreferences());
    this.codingTools = new DesktopCodingTools(this.actions, (): Promise<void> => this.readConversationPreferences(),
      onCodingTools);
    this.accountNotices = new DesktopAccountNotices(this.actions, onAccountNotices,
      (state?: Object, changed?: boolean): void => {
        this.onboarding.observeAccount(state, changed === true);
        if (state !== undefined) { this.completeAccountLogin(state); }
      });
    this.reading = new DesktopSessionReading(this.actions, onReading, afterFrame);
    this.interactions = new DesktopInteractions(this.connection, this.actions, onInteractions);
    this.interactions.setLocale(desktopAccountLocale());
    this.interactions.observeSidebarPending(onSidebarPending);
    this.connection.onStateChange((status: ConnectionState): void => {
      // CONNECTED is published only once the event stream is live over an open
      // mux, so this is the earliest point any remote stream can be opened.
      this.setLink(status === ConnectionState.CONNECTED);
      if (this.active && status !== ConnectionState.CONNECTED) { this.remoteEventsEnded(); }
    });
    this.conversation = new DesktopConversation(this.connection, onConversation,
      (): void => { this.refreshSessions(); }, this.interactions, this.actions, this.cordis, this.onLiveTurnEnd, true);
  }

  holdQuota(token: number): () => void { return this.quota.hold(token); }

  queueFontSizeStep(delta: number): boolean {
    if ((delta !== 1 && delta !== -1) || !this.active || !this.themeReady || !this.themeWritable ||
      this.themeSnapshot === undefined) { return false; }
    const epoch = this.themeEpoch;
    this.fontSizeQueue = this.fontSizeQueue
      .then((): Promise<void> => this.applyFontSizeStep(delta, epoch))
      .catch((): void => {});
    return true;
  }

  startAccountUpdates(): void {
    if (!this.active) { return; }
    this.accountWatchEnabled = true;
    this.accountNotices.connect();
  }

  accountLanguagePreference(): string { return this.accountLocalePreference; }

  async sendTimelineNotice(sessionId: string, text: string, child: boolean): Promise<string> {
    if (!this.active) { return desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_session_switched')); }
    const state = await this.actions.call('session/state', { 'sessionId': sessionId });
    if (!this.active) { return desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_session_switched')); }
    const running = getBoolean(state.value, 'running');
    if (!state.ok || running === undefined) {
      return desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_session_running_unknown'));
    }
    const mode = running ? PromptMode.STEER : PromptMode.QUEUE;
    const requestId = 'req-' + randomUuid();
    const content = [textPart(text)];
    if (child) {
      const result = await this.actions.call('subagents/prompt', {
        'childSessionId': sessionId, 'requestId': requestId, 'delivery': mode, 'content': content
      }, 15000, undefined, true);
      return result.ok && getString(result.value, 'messageId') ? '' :
        (desktopHostProblem(result) || desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_send_unconfirmed')));
    }
    const args = promptPayload(requestId, sessionId, mode, content, '');
    if (args === undefined) { return desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_send_unconfirmed')); }
    const result = await this.connection.call(SESSION_PROMPT_ENDPOINT, args, { sensitiveBody: true });
    return result.ok && projectSessionPrompt(result.value).accepted ? '' :
      (desktopHostProblem(result) || desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_send_unconfirmed')));
  }

  async completeAccountLogin(state: Object): Promise<void> {
    if (!this.active || getString(state, 'status') !== 'credential-stored') { return; }
    const attempt = getRecord(state, 'attempt');
    const id = getString(attempt, 'id');
    if (!id || getString(attempt, 'phase') !== 'succeeded' || this.initializedLoginAttempts.has(id)) { return; }
    this.initializedLoginAttempts.add(id);
    const result = await this.actions.call('session/initializeDefaultModel');
    if (this.active && result.ok) { this.actions.modelCatalogChanged(); }
  }

  dismissQuota(token: number): void {
    if (this.active && this.quota.dismiss(token)) { this.onQuotaNotice(undefined); }
  }

  dockWorkingDirectory(sessionId: string): string | undefined {
    if (this.dockConversations === undefined) { return undefined; }
    for (const binding of this.dockConversations) {
      const directory = binding.conversation.workingDirectoryFor(sessionId);
      if (directory !== undefined) { return directory; }
    }
    return undefined;
  }

  createDockConversation(onConversation: (snapshot: DesktopConversationSnapshot) => void,
    onInteractions: (items: DesktopInteraction[]) => void): DesktopDockConversation | undefined {
    if (!this.active) { return undefined; }
    const conversations = this.dockConversations ?? new Set<DesktopDockConversation>();
    this.dockConversations = conversations;
    const interactions = this.interactions.createView(onInteractions);
    const conversation = new DesktopConversation(this.connection, onConversation,
      (): void => { this.refreshSessions(); }, interactions, this.actions, this.cordis, this.onLiveTurnEnd);
    const binding: DesktopDockConversation = { conversation: conversation, interactions: interactions,
      close: (): void => {
        if (!conversations.delete(binding)) { return; }
        conversation.close();
        interactions.closeView();
      } };
    conversations.add(binding);
    conversation.setPreferences(this.busyEnterSteers, this.compactUsage, this.transcriptPolicy, this.stopSequenceMs);
    return binding;
  }

  async start(url: string, onAuthenticated?: () => void): Promise<void> {
    const host = this.connection.configure(url);
    if (host === undefined || !(await this.connection.authenticate()).ok) {
      this.workspaceError = desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_host_unavailable'));
      this.publish();
      return;
    }
    if (!this.active) {
      return;
    }
    onAuthenticated?.();
    if (this.questionDrafts !== undefined) { this.interactions.bindQuestionDrafts(this.questionDrafts, host.baseUrl); }
    const eventSink: EventSink = {
      onReady: (facts: HostFacts): void => {
        this.interactions.startEvents(facts.clientId);
        this.terminalRetentions.connect();
        this.terminalClosures.connect();
        this.terminalRosters.connect();
        this.openWorkspaceStream();
        this.reading.connect();
        this.conversation.reconnect();
        this.onPluginManagerChanged();
        this.conversation.invalidateCommands();
        this.invalidateSkills();
        this.conversation.feedback.resync();
        this.conversation.readGoalActivation();
        this.dockConversations?.forEach((binding: DesktopDockConversation): void => {
          binding.conversation.reconnect();
          binding.conversation.invalidateCommands();
          binding.conversation.feedback.resync();
          binding.conversation.readGoalActivation();
        });
        this.readConversationPreferences();
        this.actions.modelCatalogChanged();
        this.actions.permissionDefaultsChanged();
        this.scheduleCatalog.refresh();
        this.pluginInstall.reconnect();
        this.connectorAccounts.reconnect();
        this.cordis.reconnect();
        if (this.accountWatchEnabled) { this.accountNotices.connect(); }
      },
      onEvent: (frame: Object): void => {
        this.interactions.onEvent(frame);
        this.pluginInstall.observe(frame);
        this.pluginMaintenance.observe(frame);
        const event = getString(frame, 'event');
        if (this.active) { this.cordis.observe(frame); }
        if (this.active && getString(frame, 'type') === 'emit') {
          if (event === EVENT_PERMISSION_CATALOG_CHANGED) {
            this.actions.permissionDefaultsChanged();
            this.conversation.invalidatePermissions();
            this.dockConversations?.forEach((binding: DesktopDockConversation): void => {
              binding.conversation.invalidatePermissions();
            });
          } else if (event === 'deepseek-account/session-expired') {
            this.actions.invalidateReasoningTranslation();
            this.onAccountSessionNotice(this, DesktopAccountSessionNotice.SESSION_EXPIRED);
          } else if (event === 'deepseek-account/model-sign-in-required') {
            this.actions.invalidateReasoningTranslation();
            this.onAccountSessionNotice(this, DesktopAccountSessionNotice.MODEL_SIGN_IN_REQUIRED);
          }
        }
        if (event === EVENT_COMMANDS_CHANGE) {
          this.conversation.invalidateCommands();
          this.dockConversations?.forEach((binding: DesktopDockConversation): void => binding.conversation.invalidateCommands());
        }
        if (event === EVENT_PLUGIN_MANAGER_CHANGED) {
          this.conversation.invalidateCommands();
          this.dockConversations?.forEach((binding: DesktopDockConversation): void => binding.conversation.invalidateCommands());
          this.invalidateSkills();
          this.onPluginManagerChanged();
        }
        if (event === 'agent-preset/selected') {
          const session = getArray(frame, 'args')?.[0];
          if (typeof session === 'string') { this.invalidateSessionCatalogs(session); }
        }
        if (event === EVENT_GOAL_ACTIVATION_CHANGED) {
          this.conversation.observeGoalActivation(frame);
          this.dockConversations?.forEach((binding: DesktopDockConversation): void => binding.conversation.observeGoalActivation(frame));
        }
        if (event === 'schedule/changed') { this.scheduleCatalog.refresh(); }
        if (event === EVENT_LLM_ADAPTERS_UPDATED || event === EVENT_LLM_MODELS_UPDATED) {
          this.actions.modelCatalogChanged();
        }
        if (event === EVENT_LLM_ADAPTERS_UPDATED || event === EVENT_CREDENTIALS_REFERENCE_UPDATED) {
          this.onboarding.credentialsChanged();
        }
        if (event === EVENT_CREDENTIALS_RECORD_UPDATED || event === EVENT_CREDENTIALS_REFERENCE_UPDATED) {
          this.actions.modelProvidersChanged();
        }
        if (event === EVENT_SESSION_STATUS) { this.observeSessionStatus(frame); }
        if (event === EVENT_SETTINGS_DOCUMENT_UPDATED) {
          const change = getArray(frame, 'args');
          const namespace = change?.[0];
          if (namespace === DESKTOP_COT_TRANSLATION_NS) {
            this.reasoningSettingsChanged(change?.[1]);
            this.actions.modelProvidersChanged(false);
            return;
          }
          const emitted = getString(frame, 'type') === 'emit';
          if (this.active && emitted && namespace === DESKTOP_PERMISSION_SETTINGS_NS) {
            this.actions.permissionDefaultsChanged();
          }
          if (this.active && emitted && (namespace === DESKTOP_RECOMMENDATIONS_SETTINGS_NS ||
            namespace === DESKTOP_PREVIEW_SETTINGS_NS || namespace === DESKTOP_SESSION_LOG_SETTINGS_NS)) {
            this.actions.generalHostPreferencesChanged(true);
          }
          if (namespace === DESKTOP_PRESET_SETTINGS_NS) {
            this.presetRegistryChanged(change?.[1]);
          }
          if (namespace === DESKTOP_CODING_TOOLS_NS) {
            this.codingTools.invalidatePresetDecision();
          }
          if (namespace === 'ui-conversation' || namespace === 'ui-chat' || namespace === 'locale' ||
            namespace === DESKTOP_STOP_SHORTCUTS_NS ||
            namespace === DESKTOP_THEME_NS || namespace === DESKTOP_TIMELINE_NS || namespace === DESKTOP_CODING_TOOLS_NS ||
            namespace === DESKTOP_ACCOUNT_ONBOARDING_NS) {
            this.readConversationPreferences();
          }
          if (typeof namespace === 'string' && (namespace.startsWith('llm-') || namespace === 'agent-default-model')) {
            this.actions.modelCatalogChanged();
            if (namespace.startsWith('llm-')) { this.readConversationPreferences(); }
          } else {
            this.actions.modelProvidersChanged();
          }
        }
      },
      onEnd: (): void => this.remoteEventsEnded()
    };
    const opening: Promise<boolean> = this.connection.start(eventSink);
    this.refreshSessions();
    const opened: boolean = await opening;
    if (!this.active) {
      await this.connection.stop();
      return;
    }
    if (opened) {
      this.openWorkspaceStream();
      this.reading.connect();
    }
  }

  private invalidateSkills(sessionId?: string): void {
    this.actions.clearSkillCatalog(sessionId);
    this.conversation.invalidateSkills(sessionId);
    this.dockConversations?.forEach((binding: DesktopDockConversation): void =>
      binding.conversation.invalidateSkills(sessionId));
  }

  /** A preset switch composes that one session's commands and skills, never the global registry. */
  private invalidateSessionCatalogs(sessionId: string): void {
    this.invalidateSkills(sessionId);
    this.conversation.invalidateCommands(sessionId);
    this.dockConversations?.forEach((binding: DesktopDockConversation): void =>
      binding.conversation.invalidateCommands(sessionId));
  }

  private remoteEventsEnded(): void {
    this.interactions.resetEvents();
    this.terminalClosures.disconnect();
    this.conversationPreferencesVersion++;
    this.readingConversationPreferences = false;
    this.themeEpoch++;
    this.themeReady = false;
    this.themeRevision = -1;
    this.themeWritable = false;
    this.presetRegistryRevision = -1;
    this.pendingPresetRegistryRevision = undefined;
    this.reasoningSettingsRevision = -1;
    this.pendingReasoningRevision = undefined;
    this.actions.setReasoningTranslation();
    this.codingTools.connectionLost();
    if (this.unlistedRunning.size > 0) {
      this.unlistedRunning.clear();
      this.publish();
    }
  }

  private conversationPreferencesVersion: number = 0;
  private readingConversationPreferences: boolean = false;
  private presetRegistryRevision: number = -1;
  private pendingPresetRegistryRevision?: number;
  private reasoningSettingsRevision: number = -1;
  private pendingReasoningRevision?: number;
  private themeRevision: number = -1;
  private themeWritable: boolean = false;
  private themeReady: boolean = false;
  private themeEpoch: number = 0;
  private themeSnapshot?: DesktopTheme;
  private fontSizeQueue: Promise<void> = Promise.resolve();

  private reasoningSettingsChanged(value?: Object): void {
    if (!this.active) { return; }
    const revision = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    if (revision !== undefined && revision <= this.reasoningSettingsRevision) { return; }
    this.actions.setReasoningTranslation();
    if (this.readingConversationPreferences && revision !== undefined) {
      this.pendingReasoningRevision = Math.max(revision, this.pendingReasoningRevision ?? -1);
      return;
    }
    this.readConversationPreferences(-1, revision ?? -1);
  }

  private presetRegistryChanged(value?: Object): void {
    const revision = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    if (revision !== undefined && revision <= this.presetRegistryRevision) { return; }
    this.codingTools.invalidatePresetDecision();
    // A describe can emit this event while it is building the response for the same revision.
    if (this.readingConversationPreferences && revision !== undefined) {
      this.pendingPresetRegistryRevision = Math.max(this.pendingPresetRegistryRevision ?? -1, revision);
      return;
    }
    this.readConversationPreferences(revision);
  }

  private async applyFontSizeStep(delta: number, epoch: number): Promise<void> {
    if (!this.active || epoch !== this.themeEpoch || !this.themeReady || !this.themeWritable ||
      this.themeSnapshot === undefined) { return; }
    const operations = desktopFontSizeOperations(this.themeSnapshot.typography, delta);
    if (operations.length === 0) { return; }
    const result = await this.actions.call(SETTINGS_MUTATE_ENDPOINT,
      { 'ns': DESKTOP_THEME_NS, 'expectedRevision': this.themeRevision, 'ops': operations });
    if (!this.active || epoch !== this.themeEpoch) { return; }
    const revision = getNumber(result.value, 'revision');
    const value = getRecord(result.value, 'value');
    if (result.ok && revision !== undefined && value !== undefined) {
      this.applyThemeSnapshot(revision, desktopThemeFrom(value));
      return;
    }
    await this.readConversationPreferences();
  }

  private applyThemeSnapshot(revision: number, theme: DesktopTheme): void {
    if (revision < this.themeRevision) { return; }
    this.themeRevision = revision;
    this.themeSnapshot = theme;
    this.themeReady = true;
    this.onTheme(theme);
  }

  private async readConversationPreferences(checkedPresetRevision: number = -1,
    checkedReasoningRevision: number = -1): Promise<void> {
    const version = ++this.conversationPreferencesVersion;
    this.readingConversationPreferences = true;
    const result = await this.actions.call(SETTINGS_DESCRIBE_ENDPOINT, {});
    if (!this.active || version !== this.conversationPreferencesVersion) { return; }
    this.readingConversationPreferences = false;
    const pending = this.pendingPresetRegistryRevision;
    this.pendingPresetRegistryRevision = undefined;
    const pendingReasoning = this.pendingReasoningRevision ?? -1;
    this.pendingReasoningRevision = undefined;
    const namespaces = result.ok ? getArray(result.value, 'namespaces') : undefined;
    const presetRegistry = namespaces?.find((row: Object): boolean =>
      getString(row, 'ns') === DESKTOP_PRESET_SETTINGS_NS);
    const registryRevision = getNumber(presetRegistry, 'revision') ?? -1;
    const reasoning = namespaces?.find((row: Object): boolean => getString(row, 'ns') === DESKTOP_COT_TRANSLATION_NS);
    const reasoningRevision = getNumber(reasoning, 'revision') ?? -1;
    if ((pending !== undefined && pending > Math.max(registryRevision, checkedPresetRevision)) ||
      pendingReasoning > Math.max(reasoningRevision, checkedReasoningRevision)) {
      await this.readConversationPreferences(Math.max(pending ?? -1, checkedPresetRevision),
        Math.max(pendingReasoning, checkedReasoningRevision));
      return;
    }
    if (!result.ok) {
      this.onboarding.observeSettings();
      if (this.timelinePreferences === undefined) { this.applyTimelinePreferences(DEFAULT_DESKTOP_TIMELINE_PREFERENCES); }
      return;
    }
    this.presetRegistryRevision = registryRevision < 0 ? checkedPresetRevision : registryRevision;
    const settings = namespaces?.find((row: Object): boolean =>
      getString(row, 'ns') === 'ui-conversation');
    const chat = namespaces?.find((row: Object): boolean => getString(row, 'ns') === 'ui-chat');
    const chatValue = getRecord(chat, 'value');
    const shortcuts = namespaces?.find((row: Object): boolean => getString(row, 'ns') === DESKTOP_STOP_SHORTCUTS_NS);
    this.stopSequenceMs = desktopStopSequenceMs(getNumber(getRecord(shortcuts, 'value'), 'stopSequenceMs'));
    this.browserInDock = getString(chatValue, 'linkOpening') !== 'new-tab';
    this.compactUsage = getString(chatValue, 'performanceUsage') === 'compact';
    this.transcriptPolicy = readDesktopTranscriptPolicy(chatValue);
    const timeline = namespaces?.find((row: Object): boolean => getString(row, 'ns') === DESKTOP_TIMELINE_NS);
    this.applyTimelinePreferences(desktopTimelinePreferences(getRecord(timeline, 'value')));
    const locale = namespaces?.find((row: Object): boolean => getString(row, 'ns') === 'locale');
    const theme = namespaces?.find((row: Object): boolean => getString(row, 'ns') === DESKTOP_THEME_NS);
    const themeRevision = getNumber(theme, 'revision');
    const themeValue = getRecord(theme, 'value');
    if (themeValue !== undefined && themeRevision !== undefined && themeRevision >= 0) {
      if (themeRevision >= this.themeRevision) {
        const writable = getBoolean(result.value, 'writable') === true;
        if (!writable && this.themeWritable) { this.themeEpoch++; }
        this.themeWritable = writable;
        this.applyThemeSnapshot(themeRevision, desktopThemeFrom(themeValue));
      }
    } else {
      if (this.themeReady) { this.themeEpoch++; }
      this.themeReady = false;
      this.themeWritable = false;
      this.themeRevision = -1;
      if (themeValue !== undefined) { this.onTheme(desktopThemeFrom(themeValue)); }
    }
    const language = getString(getRecord(locale, 'value'), 'preference') ?? 'system';
    // 账号引导只依赖已核验的设置快照。主题回调可能切换宿主，通知前复核代次。
    if (!this.active || version !== this.conversationPreferencesVersion) { return; }
    this.onboarding.setLocale(language);
    this.onboarding.observeSettings(result.value);
    this.reasoningSettingsRevision = Math.max(reasoningRevision, checkedReasoningRevision);
    /*
     * 设置快照里没有 cot-translation 的 namespace 行时，不代表插件没装：它可能只"声明"了命名空间
     * 而没有写入任何值。此时若插件确实启用，仍要给出 setting，否则 DesktopReasoningBody.refresh()
     * 会在第一道判断就静默返回——用户看不到译文，也看不到任何失败提示（真机实测正是如此）。
     */
    let translationEnabled: boolean = reasoning !== undefined;
    if (!translationEnabled) {
      const inventory = await this.actions.call(PLUGIN_INVENTORY_ENDPOINT, {});
      if (!this.active || version !== this.conversationPreferencesVersion) { return; }
      translationEnabled = inventory.ok && (getArray(inventory.value, 'entries') ?? []).some((row: Object): boolean =>
        getBoolean(row, 'enabled') === true && getString(row, 'moduleName') === DESKTOP_COT_TRANSLATION_BUNDLE);
    }
    this.actions.setReasoningTranslation(!translationEnabled ? undefined :
      { revision: Math.max(reasoningRevision, 0), locale: desktopAccountLocale(language) });
    if (this.accountLocalePreference !== language) {
      this.accountLocalePreference = language;
      this.onSessionMenuLanguage(language);
    }
    this.codingTools.observeSettings(result.value);
    this.interactions.setLocale(desktopAccountLocale(language));
    this.accountNotices.setLocale(language);
    this.connectorAccounts.setLocale(language);
    this.busyEnterSteers = getString(getRecord(settings, 'value'), 'busyEnter') === 'steer';
    this.conversation.setPreferences(this.busyEnterSteers, this.compactUsage, this.transcriptPolicy, this.stopSequenceMs);
    this.dockConversations?.forEach((binding: DesktopDockConversation): void => {
      binding.conversation.setPreferences(this.busyEnterSteers, this.compactUsage, this.transcriptPolicy,
        this.stopSequenceMs);
    });
  }

  private applyTimelinePreferences(value: DesktopTimelinePreferences): void {
    const previous = this.timelinePreferences;
    if (previous?.decimals === value.decimals && previous?.autoOpenSidebar === value.autoOpenSidebar &&
        previous?.segmentedProgress === value.segmentedProgress &&
        previous?.reportsEnabled === value.reportsEnabled) { return; }
    this.timelinePreferences = value;
    this.onTimelinePreferences(value);
  }

  private openWorkspaceStream(): void {
    if (!this.active || this.stopWorkspace !== undefined) {
      return;
    }
    const empty: Record<string, Object> = {};
    const args: Object | undefined = argsFor(WORKSPACE_FOLLOW_ENDPOINT, empty);
    if (args !== undefined) {
      const sink: StreamSink = {
        onItem: (frame: Object): void => this.onWorkspaceFrame(frame),
        onError: (): void => this.workspaceStreamEnded(),
        onEnd: (): void => this.workspaceStreamEnded()
      };
      this.stopWorkspace = this.connection.openStream(WORKSPACE_FOLLOW_ENDPOINT, args, sink);
    }
    if (this.stopWorkspace === undefined) {
      this.workspaceStreamEnded();
    }
  }

  workspacePath(workspaceId: string): string {
    return this.workspaces.find((row: DesktopWorkspaceRow): boolean => row.id === workspaceId)?.path ?? '';
  }

  async createWorkspace(path: string): Promise<DesktopWorkspaceCreation> {
    const result = await this.actions.call('workspace/create', { 'path': path }, 15000, undefined, true);
    if (!this.active || !result.ok) {
      return { id: '', problem: desktopHostProblem(result) };
    }
    const record = getRecord(result.value, 'workspace');
    const workspace = record === undefined ? undefined : workspaceFromHost(record);
    if (workspace === undefined) { return { id: '', problem: '' }; }
    if (!this.workspaces.some((row: DesktopWorkspaceRow): boolean => row.id === workspace.id)) {
      this.workspaces = [...this.workspaces, workspace];
      this.publish();
    }
    return { id: workspace.id, problem: '' };
  }

  creatorWorkspace(sessionId: string): string {
    const owner = this.workspaces.find((row: DesktopWorkspaceRow): boolean => row.sessionIds.includes(sessionId));
    if (owner !== undefined) { return owner.id; }
    const activity: Map<string, number> = new Map();
    for (const session of this.sessions) { activity.set(session.id, session.updatedAt); }
    let chosen = '';
    let newest = Number.NEGATIVE_INFINITY;
    for (const workspace of this.workspaces) {
      let last = Number.NEGATIVE_INFINITY;
      for (const id of workspace.sessionIds) { last = Math.max(last, activity.get(id) ?? Number.NEGATIVE_INFINITY); }
      if (last === Number.NEGATIVE_INFINITY) {
        const created = Date.parse(workspace.createdAt);
        if (Number.isFinite(created)) { last = created; }
      }
      if (!chosen || last > newest) { chosen = workspace.id; newest = last; }
    }
    return chosen;
  }

  private reusableBlank(workspaceId: string, preset: string): string {
    const workspace = this.workspaces.find((row: DesktopWorkspaceRow): boolean => row.id === workspaceId);
    if (workspace === undefined) { return ''; }
    const blank = this.sessions.find((session: SessionListItem): boolean => {
      if (!session.blank || session.cwd !== workspace.path || !workspace.sessionIds.includes(session.id) ||
        this.archivedIds.has(session.id)) { return false; }
      const values = getRecord(getRecord(session.raw, 'projections'), 'values');
      const current = getString(values, PROJECTION_AGENT_PRESET);
      return !preset || current === undefined || current === preset;
    });
    return blank?.id ?? '';
  }

  async createSession(workspaceId: string, preset: string = ''): Promise<DesktopSessionCreation> {
    return this.createInWorkspace(workspaceId, this.reusableBlank(workspaceId, preset), preset);
  }

  async selectBlankSessionPreset(sessionId: string, preset: string): Promise<RpcResult> {
    const result = await this.actions.call(AGENT_PRESETS_SELECT_ENDPOINT, { 'agentId': sessionId, 'agentPreset': preset });
    if (this.active && result.ok && result.value === preset) { await this.refreshSessions(); }
    return result;
  }

  private canRestoreBlank(workspaceId: string, sessionId: string): boolean {
    const workspace = this.workspaces.find((row: DesktopWorkspaceRow): boolean => row.id === workspaceId);
    return workspace !== undefined && workspace.sessionIds.includes(sessionId) && !this.archivedIds.has(sessionId) &&
      this.sessions.some((row: SessionListItem): boolean => row.id === sessionId && row.blank && row.cwd === workspace.path);
  }

  savedBlankWorkspace(sessionId: string, cwd: string): string {
    return this.workspaces.find((row: DesktopWorkspaceRow): boolean =>
      row.path === cwd && row.sessionIds.includes(sessionId))?.id ?? '';
  }

  async restoreBlankSession(workspaceId: string, sessionId: string, stillSelected: () => boolean):
    Promise<DesktopSessionCreation> {
    if (!this.canRestoreBlank(workspaceId, sessionId)) { return { id: '', problem: '' }; }
    const result = await this.actions.call('session/projections', { 'sessionId': sessionId });
    if (!this.active || !stillSelected() || !this.canRestoreBlank(workspaceId, sessionId)) {
      return { id: '', problem: '' };
    }
    if (!result.ok) { return { id: '', problem: desktopHostProblem(result) }; }
    const preset = getString(getRecord(result.value, 'values'), PROJECTION_AGENT_PRESET) ?? '';
    return this.createInWorkspace(workspaceId, sessionId, preset, stillSelected);
  }

  private async createInWorkspace(workspaceId: string, sessionId: string, preset: string,
    restore?: () => boolean): Promise<DesktopSessionCreation> {
    const args = sessionCreatePayload(workspaceId, '', sessionId, preset);
    if (args === undefined) {
      return { id: '', problem: '' };
    }
    const result = await this.connection.call(SESSION_CREATE_ENDPOINT, args);
    if (this.active && restore !== undefined && !result.ok && preset && restore() &&
      this.canRestoreBlank(workspaceId, sessionId) && UNAVAILABLE_PRESETS.includes(result.error?.code ?? '')) {
      return this.createInWorkspace(workspaceId, sessionId, '');
    }
    if (!this.active || !result.ok) {
      return { id: '', problem: desktopHostProblem(result) };
    }
    const created = projectSessionCreate(result.value);
    const id = created?.sessionId ?? '';
    if (id.length > 0) {
      if (sessionId && sessionId !== id) {
        // The named candidate may have received a message since the last session list.
        this.actions.call('session/projections', { 'sessionId': sessionId }).catch((): void => {});
      }
      await this.refreshSessions();
    }
    if (preset && created?.agentPreset !== undefined && created.agentPreset !== preset) {
      return { id: '', problem: '' };
    }
    return { id: id, problem: '' };
  }

  async forkSession(sessionId: string, atSeq?: number): Promise<DesktopForkResult> {
    const source = this.sessions.find((session: SessionListItem): boolean => session.id === sessionId);
    const request: Record<string, Object> = { 'sessionId': sessionId, 'allowMigration': atSeq !== undefined };
    if (atSeq !== undefined) { request['atSeq'] = atSeq; }
    const result = await this.actions.call(SESSION_FORK_ENDPOINT, request);
    if (!this.active) { return { id: '', problem: '' }; }
    if (!result.ok) {
      if (result.error?.code === 'session/workspace-attach-failed') { await this.refreshSessions(); }
      const code = result.error?.code;
      return { id: '', problem: code === 'session/migration-required' ?
        desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_fork_migration_required')) :
        (code === 'session/fork-unavailable' ?
          desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_fork_no_completed_turn')) :
          result.error?.message || desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_fork_failed'))) };
    }
    const id = getString(result.value, 'sessionId') ?? '';
    if (!id) {
      return { id: '', problem: desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_fork_no_id')) };
    }
    let problem = '';
    if (source?.title) {
      const taken = new Set<string>(this.sessions.map((session: SessionListItem): string => session.title));
      const renamed = await this.actions.call('session/rename', { 'sessionId': id, 'title': desktopForkTitle(source.title, taken) });
      if (!renamed.ok) {
        problem = desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_fork_rename_failed'));
      }
    }
    await this.refreshSessions();
    return { id: id, problem: problem };
  }

  async manage(endpoint: string, payload: Record<string, Object>): Promise<string> {
    if (endpoint === 'workspace/insertBefore') { return this.reorderWorkspace(payload); }
    const result = await this.actions.call(endpoint, payload);
    if (!result.ok) {
      return result.error?.message ?? desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_host_save_failed'));
    }
    if (endpoint === 'session/rename') {
      await this.refreshSessions();
    }
    return '';
  }

  private applyWorkspaceOrder(ids: string[]): void {
    const ranks = new Map<string, number>();
    ids.forEach((id: string, index: number): void => { ranks.set(id, index); });
    this.workspaces = this.workspaces.slice().sort((a: DesktopWorkspaceRow, b: DesktopWorkspaceRow): number =>
      (ranks.get(a.id) ?? ids.length) - (ranks.get(b.id) ?? ids.length));
  }

  private async reorderWorkspace(payload: Record<string, Object>): Promise<string> {
    const previous = this.workspaces.map((row: DesktopWorkspaceRow): string => row.id);
    const id = getString(payload, 'workspaceId') ?? '';
    const optimistic = desktopInsertWorkspaceBefore(previous, id, getString(payload, 'beforeWorkspaceId'));
    if (optimistic === undefined) { return ''; }
    const revision = this.workspaceOrderRevision;
    this.applyWorkspaceOrder(optimistic);
    this.publish();
    const result = await this.actions.call('workspace/insertBefore', payload);
    if (!this.active) { return ''; }
    const returned = getArray(result.value, 'workspaceIds');
    const confirmed = returned === undefined ? [] : toStringArray(returned);
    const accepted = result.ok && confirmed.includes(id) && new Set<string>(confirmed).size === confirmed.length;
    // A follow frame can carry a newer complete order while this request is still returning.
    if (revision === this.workspaceOrderRevision) {
      this.applyWorkspaceOrder(accepted ? confirmed : previous);
      this.publish();
    }
    return accepted ? '' :
      (result.error?.message ?? desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_host_save_order_failed')));
  }

  stop(): void {
    this.active = false;
    this.setLink(false);
    this.actions.setReasoningTranslation();
    this.terminalRosters.dispose();
    this.terminalRetentions.dispose();
    this.terminalClosures.dispose();
    this.quota.clear();
    this.pluginInstall.dispose();
    this.pluginMaintenance.dispose();
    this.connectorAccounts.dispose();
    this.cordis.dispose();
    this.onboarding.stop();
    this.codingTools.stop();
    this.accountNotices.stop();
    this.dockConversations?.forEach((binding: DesktopDockConversation): void => binding.close());
    this.reading.close();
    this.conversation.close();
    this.interactions.select('');
    this.interactions.resetEvents();
    this.stopWorkspace?.();
    this.connection.stop();
  }

  refreshSessions(): Promise<void> {
    if (!this.active) { return Promise.resolve(); }
    return new Promise<void>((resolve: () => void): void => {
      this.sessionRefreshWaiters.push(resolve);
      if (!this.refreshingSessions) { this.drainSessionRefreshes(); }
    });
  }

  private async drainSessionRefreshes(): Promise<void> {
    this.refreshingSessions = true;
    while (this.sessionRefreshWaiters.length > 0) {
      const waiters = this.sessionRefreshWaiters;
      this.sessionRefreshWaiters = [];
      try {
        if (this.active) { await this.readSessionList(); }
      } catch (_) {
        if (this.active && this.sessionRefreshWaiters.length === 0) {
          this.sessionError = desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_session_list_failed'));
          this.publish();
        }
      } finally {
        waiters.forEach((resolve: () => void): void => { resolve(); });
      }
    }
    this.refreshingSessions = false;
  }

  private async readSessionList(): Promise<void> {
    const empty: Record<string, Object> = {};
    const args: Object | undefined = sessionListPayload(empty);
    if (args === undefined) {
      this.sessionError = desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_session_list_protocol_unsupported'));
      this.publish();
      return;
    }
    const result = await this.connection.call(sessionListEndpoint(), args);
    // Changes received during this read share the next snapshot.
    if (!this.active || this.sessionRefreshWaiters.length > 0) { return; }
    if (result.ok) {
      this.sessions = projectSessionList(result.value).items;
      this.sessions.forEach((row: SessionListItem): void => { this.unlistedRunning.delete(row.id); });
      this.sessionsReady = true;
      this.sessionError = '';
    } else {
      this.sessionError = desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_session_list_failed'));
    }
    this.publish();
  }

  private observeSessionStatus(frame: Object): void {
    const args = getArray(frame, 'args');
    const id = args?.[0];
    const running = args?.[1];
    if (typeof id !== 'string' || typeof running !== 'boolean' || !this.active) { return; }
    // Defining or removing a stopped plugin may finish without a Cordis broadcast.
    if (!running) { this.cordis.refresh(); }
    const previous = this.sessions.find((row: SessionListItem): boolean => row.id === id);
    if (previous === undefined) {
      if (this.unlistedRunning.has(id) === running) { return; }
      if (running) { this.unlistedRunning.add(id); }
      else { this.unlistedRunning.delete(id); }
      this.publish();
      return;
    }
    if (previous.running === running) { return; }
    const updated: SessionListItem = { id: previous.id, title: previous.title, cwd: previous.cwd, blank: previous.blank,
      raw: previous.raw, running: running, createdAt: previous.createdAt, updatedAt: previous.updatedAt,
      parentSessionId: previous.parentSessionId, origin: previous.origin };
    this.sessions = this.sessions.map((row: SessionListItem): SessionListItem => row.id === id ? updated : row);
    this.publish();
  }

  private onWorkspaceFrame(frame: Object): void {
    if (!this.active) {
      return;
    }
    const type = getString(frame, 'type');
    if (type === 'baseline' || type === 'replace') {
      const value = getRecord(frame, 'value');
      if (value === undefined) {
        return;
      }
      const rows: DesktopWorkspaceRow[] = [];
      for (const item of getArray(value, 'items') ?? []) {
        const row = workspaceFromHost(item);
        if (row !== undefined) {
          rows.push(row);
        }
      }
      this.workspaceOrderRevision++;
      this.workspaces = rows;
      this.archivedIds = new Set<string>(toStringArray(getArray(value, 'archivedSessionIds') ?? []));
      this.pinnedIds = toStringArray(getArray(value, 'pinnedSessionIds') ?? []);
      this.workspaceReady = true;
      this.workspaceError = '';
    } else if (type === 'upsert') {
      const workspace = getRecord(frame, 'workspace');
      const row = workspace === undefined ? undefined : workspaceFromHost(workspace);
      if (row !== undefined) {
        const index = this.workspaces.findIndex((current: DesktopWorkspaceRow): boolean => current.id === row.id);
        this.workspaces = this.workspaces.slice();
        if (index < 0) {
          this.workspaces.push(row);
        } else {
          this.workspaces[index] = row;
        }
      }
    } else if (type === 'remove') {
      const id = getString(frame, 'workspaceId');
      this.workspaces = this.workspaces.filter((row: DesktopWorkspaceRow): boolean => row.id !== id);
    } else if (type === 'order') {
      this.workspaceOrderRevision++;
      this.applyWorkspaceOrder(toStringArray(getArray(frame, 'workspaceIds') ?? []));
    } else if (type === 'pinned') {
      this.pinnedIds = toStringArray(getArray(frame, 'pinnedSessionIds') ?? []);
    } else if (type === 'archived') {
      this.archivedIds = new Set<string>(toStringArray(getArray(frame, 'archivedSessionIds') ?? []));
    }
    this.publish();
    if (type === 'upsert' || type === 'replace' || type === 'archived') {
      this.refreshSessions();
    }
  }

  private workspaceStreamEnded(): void {
    this.stopWorkspace = undefined;
    this.workspaceError = desktopWorkspaceDataText($r('app.string.desktop_workspace_r16_workspace_stream_ended'));
    this.publish();
  }

  private publish(): void {
    if (this.active) {
      const ready = this.workspaceReady && this.sessionsReady;
      this.listener({
        workspaces: this.workspaces,
        sessions: this.sessions,
        unlistedRunning: Array.from(this.unlistedRunning),
        archivedIds: Array.from(this.archivedIds),
        pinned: this.pinnedIds,
        ready: ready,
        error: this.workspaceError || this.sessionError
      });
      if (ready && !this.accountWatchScheduled) {
        this.accountWatchScheduled = true;
        this.afterFrame((): void => {
          if (this.active) {
            this.startAccountUpdates();
            this.cordis.start();
          }
        });
      }
    }
  }
}
