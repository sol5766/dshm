import { common } from '@kit.AbilityKit';
import { getString } from 'connection';
import { OPEN_LINK_CTX_KEY } from 'platform';
import { DesktopHostActions } from './DesktopHostActions';

/** 模型层无 UI 上下文：经 EntryAbility 存入 AppStorage 的应用上下文读取任务文案资源（跟随应用语言）。 */
function desktopTerminalRetentionText(key: Resource, fallback: string): string {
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

type TerminalRetentionListener = (problem: string, code?: string) => void;

interface DesktopTerminalHold {
  sessionId: string;
  id: string;
  stop?: () => void;
  generation: number;
  ready: boolean;
  problem: string;
  listeners: Set<TerminalRetentionListener>;
}

/** The workspace window owns a hold for each distinct terminal in its open dock tabs. */
export class DesktopTerminalRetentions {
  private readonly host: DesktopHostActions;
  private readonly holds = new Map<string, Map<string, DesktopTerminalHold>>();
  private connected: boolean = false;

  constructor(host: DesktopHostActions) { this.host = host; }

  setTabs(sessionId: string, ids: string[]): void {
    const wanted = new Set<string>(ids);
    let session = this.holds.get(sessionId);
    if (session === undefined && wanted.size === 0) { return; }
    if (session === undefined) {
      session = new Map<string, DesktopTerminalHold>();
      this.holds.set(sessionId, session);
    }
    session.forEach((hold: DesktopTerminalHold, id: string): void => {
      if (!wanted.has(id)) {
        session?.delete(id);
        this.release(hold);
      }
    });
    for (const id of wanted) {
      if (id && !session.has(id)) {
        const hold: DesktopTerminalHold = { sessionId: sessionId, id: id, generation: 0,
          ready: false, problem: '', listeners: new Set<TerminalRetentionListener>() };
        session.set(id, hold);
        this.open(hold);
      }
    }
    if (session.size === 0) { this.holds.delete(sessionId); }
  }

  connect(): void {
    this.connected = true;
    this.holds.forEach((session: Map<string, DesktopTerminalHold>): void => {
      session.forEach((hold: DesktopTerminalHold): void => this.open(hold));
    });
  }

  dispose(): void {
    this.connected = false;
    this.holds.forEach((session: Map<string, DesktopTerminalHold>): void => {
      session.forEach((hold: DesktopTerminalHold): void => this.release(hold));
    });
    this.holds.clear();
  }

  observe(sessionId: string, id: string, listener: TerminalRetentionListener): () => void {
    const hold = this.holds.get(sessionId)?.get(id);
    if (hold === undefined) {
      listener(desktopTerminalRetentionText($r('app.string.desktop_files_r16_terminal_tab_closed'), 'Terminal tab closed'));
      return (): void => {};
    }
    hold.listeners.add(listener);
    if (hold.ready) { listener(''); }
    else {
      // Entering or explicitly retrying a tab may retry a terminal-domain failure once.
      hold.problem = '';
      this.open(hold);
    }
    return (): void => { hold.listeners.delete(listener); };
  }

  private open(hold: DesktopTerminalHold): void {
    if (!this.connected || hold.stop !== undefined || hold.problem) { return; }
    const generation = ++hold.generation;
    hold.stop = this.host.watch('terminal/retain', { 'sessionId': hold.sessionId, 'id': hold.id }, {
      onItem: (value: Object): void => {
        if (generation !== hold.generation || hold.ready || getString(value, 'type') !== 'retained') { return; }
        hold.ready = true;
        hold.listeners.forEach((listener: TerminalRetentionListener): void => listener(''));
      },
      onError: (code: string, message: string): void => {
        if (generation !== hold.generation) { return; }
        hold.stop = undefined;
        hold.ready = false;
        if (code.startsWith('carrier/')) { return; }
        this.fail(hold, message || desktopTerminalRetentionText(
          $r('app.string.desktop_files_r16_terminal_retain_failed'), 'Unable to retain the terminal'), code);
      },
      onEnd: (): void => {
        if (generation !== hold.generation) { return; }
        hold.stop = undefined;
        hold.ready = false;
        this.fail(hold, desktopTerminalRetentionText(
          $r('app.string.desktop_files_r16_terminal_closed'), 'Terminal closed or unavailable'));
      }
    });
  }

  private fail(hold: DesktopTerminalHold, problem: string, code?: string): void {
    hold.problem = problem;
    hold.listeners.forEach((listener: TerminalRetentionListener): void => listener(problem, code));
  }

  private release(hold: DesktopTerminalHold): void {
    hold.generation++;
    hold.listeners.clear();
    hold.stop?.();
    hold.stop = undefined;
  }
}
