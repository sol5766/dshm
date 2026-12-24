import { common } from '@kit.AbilityKit';
import { SESSION_NOT_FOUND } from 'dshcompat';
import { DesktopHostActions, desktopHostProblem } from './DesktopHostActions';
import { finishDesktopDockTerminalClose, stageDesktopDockTerminalClose } from './DesktopRightDockPreference';
import type { DesktopDockLayout } from './DesktopRightDock';

interface TerminalCloseRequest {
  sessionId: string;
  id: string;
  title: string;
}

export interface DesktopTerminalCloseFailure {
  sessionId: string;
  id: string;
  title: string;
  message: string;
  saveFailed: boolean;
}

/** Owns Host cleanup beyond the lifetime of a terminal tab. */
export class DesktopTerminalClosures {
  private readonly host: DesktopHostActions;
  private readonly pending = new Map<string, TerminalCloseRequest>();
  private readonly staging = new Set<string>();
  private readonly running = new Set<string>();
  private readonly acknowledged = new Set<string>();
  private readonly closed = new Set<string>();
  private readonly failures = new Map<string, DesktopTerminalCloseFailure>();
  private context?: common.Context;
  private origin: string = '';
  private connected: boolean = false;
  private active: boolean = true;
  private generation: number = 0;
  private publishFailures?: (failures: DesktopTerminalCloseFailure[]) => void;

  constructor(host: DesktopHostActions) { this.host = host; }

  bind(context: common.Context | undefined, origin: string,
    publish: (failures: DesktopTerminalCloseFailure[]) => void): void {
    this.context = context;
    this.origin = origin;
    this.publishFailures = publish;
  }

  connect(): void {
    this.connected = true;
    this.generation++;
    this.pending.forEach((request: TerminalCloseRequest): void => { this.cleanup(request.sessionId, request.id); });
  }

  disconnect(): void { this.connected = false; }
  dispose(): void {
    this.active = false;
    this.disconnect();
    this.publishFailures = undefined;
  }

  recover(stored: Map<string, string[]>, titles?: Map<string, Map<string, string>>): void {
    stored.forEach((ids: string[], sessionId: string): void => {
      ids.forEach((id: string): void => {
        const key = this.key(sessionId, id);
        if (this.closed.has(key) || this.staging.has(key) || this.pending.has(key)) { return; }
        this.pending.set(key, { sessionId: sessionId, id: id, title: titles?.get(sessionId)?.get(id) ?? '' });
        this.cleanup(sessionId, id);
      });
    });
  }

  hides(sessionId: string, id: string): boolean {
    const key = this.key(sessionId, id);
    return this.pending.has(key) || this.closed.has(key);
  }

  async stage(sessionId: string, id: string, layout: DesktopDockLayout, title: string = ''): Promise<boolean> {
    if (!this.active) { return false; }
    const key = this.key(sessionId, id);
    this.staging.add(key);
    try {
      const savedTitle = title.trim().slice(0, 120);
      if (!(await stageDesktopDockTerminalClose(this.context, this.origin, sessionId, id, layout, savedTitle))) {
        return false;
      }
      this.pending.set(key, { sessionId: sessionId, id: id, title: savedTitle });
      return true;
    } finally {
      this.staging.delete(key);
    }
  }

  retry(sessionId: string, id: string): void {
    if (this.failures.has(this.key(sessionId, id))) { this.cleanup(sessionId, id); }
  }

  async cleanup(sessionId: string, id: string): Promise<void> {
    const key = this.key(sessionId, id);
    const request = this.pending.get(key);
    if (!this.active || !this.connected || request === undefined || this.running.has(key)) { return; }
    const generation = this.generation;
    this.running.add(key);
    if (this.failures.delete(key)) { this.emitFailures(); }
    try {
      if (!this.acknowledged.has(key)) {
        const result = await this.host.call('terminal/close', { 'agentId': sessionId, 'id': id });
        const code = result.error?.code;
        if (!result.ok && code !== SESSION_NOT_FOUND && code !== 'terminal/unavailable') {
          this.fail(request, key, generation, desktopHostProblem(result));
          return;
        }
        this.acknowledged.add(key);
      }
      if (await finishDesktopDockTerminalClose(this.context, this.origin, sessionId, id)) {
        this.pending.delete(key);
        this.acknowledged.delete(key);
        this.closed.add(key);
      } else {
        this.fail(request, key, generation, '', true);
      }
    } catch (_) {
      this.fail(request, key, generation, '');
    } finally {
      this.running.delete(key);
      if (generation !== this.generation) { this.cleanup(sessionId, id); }
    }
  }

  private fail(request: TerminalCloseRequest, key: string, generation: number, message: string,
    saveFailed: boolean = false): void {
    if (!this.active || generation !== this.generation) { return; }
    this.failures.set(key, { sessionId: request.sessionId, id: request.id, title: request.title,
      message: message, saveFailed: saveFailed });
    this.emitFailures();
  }

  private emitFailures(): void { this.publishFailures?.(Array.from(this.failures.values())); }

  private key(sessionId: string, id: string): string { return JSON.stringify([sessionId, id]); }
}
