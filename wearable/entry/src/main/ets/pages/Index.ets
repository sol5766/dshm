import { WatchGestures } from '../remote/WatchGestures';
import { WatchCache } from '../remote/WatchCache';
import { WatchComputerPage, WatchHostRecord } from './WatchComputerPage';
import { WatchMessage, WatchPending, unconfirmed, watchTime } from '../remote/WatchDelivery';
import { Answer, Question, WatchQuestions } from '../components/WatchQuestions';
import { WatchChatMenu } from '../components/WatchChatMenu';
import { deviceInfo } from '@kit.BasicServicesKit';
import { companion } from '../remote/WatchWear';
import { SecretLoadState, SecretStore } from '../remote/SecretStore';
import { near } from '../remote/WatchNear';
import { WatchLan } from '../remote/WatchLan';
import { WatchPairCode } from '../components/WatchPairCode';
import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import { distributedDataObject, preferences } from '@kit.ArkData';
import { util } from '@kit.ArkTS';
import { audio } from '@kit.AudioKit';

import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { ArcList, ArcListItem, LengthMetrics } from '@kit.ArkUI';
import { allConversations, Folder, orderedFolders, moveFolder, Session } from '../remote/Folder';
import { FolderOrder } from './FolderOrder';
import { WatchSessionPage } from './WatchSessionPage';
import { WatchConversation, DshrcModelOption } from '../remote/WatchConversation';
import { WatchReplyBar } from '../components/WatchReplyBar';
import { buildWatchMessageRow } from '../components/WatchMessageRow';
import { WatchArcRow, buildArcFeedRows } from '../remote/WatchMarkdown';
import { WatchHaptics } from '../remote/WatchHaptics';

interface Channel extends distributedDataObject.DataObject {
  request: string;
  response: string;
}
class Fields {
  request: string = '';
  response: string = '';
}
interface Reply {
  prefix?: number;
  requestId?: string;
  reasoningEffort?: string;
  push?: boolean;
  stream: string;
  callId: string;
  questions: Question[];
  change: number;
  models: DshrcModelOption[];
  provider: string;
  remember?: string;
  device?: string;
  seq: number;
  ok: boolean;
  voice: boolean;
  text: string;
  items: WatchMessage[];
  folders: Folder[];
  running: boolean;
  id: string;
}
class Command {
  since?: number;
  callId: string = '';
  answers: Answer[] = [];
  device: string = deviceInfo.marketName || deviceInfo.productModel || '鸿蒙手表';
  reasoningEffort: string = '';
  provider: string = '';
  model: string = '';
  attempt: number = 0;
  seq: number = 0;
  action: string = '';
  id: string = '';
  text: string = '';
  audio: string = '';
}

@Entry
@ComponentV2
struct Index {
  @Local questions: Question[] = [];
  @Local answering: boolean = false;
  private callId: string = '';
  private answered: string = '';
  private submitted: string = '';
  private history: WatchArcRow[] = [];
  private stream: string = '';
  private lastAssistant: string = '';
  private change: number = 0;
  private refreshTimer: number = -1;
  private lastMessage: number = -1;
  private pendingMessages: WatchPending[] = [];
  private outgoing: string = '';
  private pendingId: string = '';
  @Local restoring: boolean = true;
  @Local syncing: boolean = false;
  @Local pull: number = 0;
  @Local devices: boolean = false;
  @Local transports: string[] = [];
  @Local names: string[] = [];
  @Local online: number[] = [];
  @Local slot: number = 0;
  private lanes: Map<number, WatchLan> = new Map();
  private credentials: Map<number, string> = new Map();
  private stopped: boolean = false;
  @Local paired: boolean = false;
  private retry: number = -1;
  private syncDelay: number = 350;
  @Local suffix: string = '';
  private lan?: WatchLan;
  @Local code: string = '';
  @Local note: string = '';
  @Local connected: boolean = false;
  @Local busy: boolean = false;
  @Local chat: WatchConversation = new WatchConversation();
  @Local title: string = '';
  @Local folders: Folder[] = [];
  @Local deck: number = 1;
  private listScrollPositions: Map<string, number> = new Map<string, number>();

  private listScrollKey(folderId: string): string {
    return this.slot.toString() + '|' + folderId;
  }

  private savedListIndex(folderId: string): number {
    return this.listScrollPositions.get(this.listScrollKey(folderId)) ?? 0;
  }

  private saveListIndex(folderId: string, index: number): void {
    const safe = Math.max(0, Math.floor(index));
    const key = this.listScrollKey(folderId);
    if (safe === 0) this.listScrollPositions.delete(key);
    else this.listScrollPositions.set(key, safe);
  }
  @Local ordering: boolean = false;
  @Local following: boolean = true;
  @Local menu: boolean = false;
  private cache: WatchCache = new WatchCache();
  private windowSize: number = 24;
  @Local older: boolean = false;
  private prefs?: preferences.Preferences;
  private scroll: Scroller = new Scroller();
  private poll: number = -1;
  private tick: number = -1;
  private retries: number = 0;
  private direct: boolean = false;
  private focusTimer: number = -1;
  private followTimer: number = -1;
  private peer: string = '';
  private visible: boolean = true;
  @Local sessionId: string = '';
  private channel?: Channel;
  private handshake: number = -1;
  private seq: number = 0;
  private seqCounter: number = 0;
  private action: string = '';
  private timeout: number = -1;
  private recorder?: audio.AudioCapturer;
  private pcm: Uint8Array = new Uint8Array(256000);
  private pcmSize: number = 0;
  private stopTimer: number = -1;
  private generation: number = 0;

  @Monitor('sessionId', 'title')
  private syncContinueTarget(): void {
    AppStorage.setOrCreate('dshActiveSessionId', this.sessionId);
    AppStorage.setOrCreate('dshActiveSessionTitle', this.sessionId ? this.title : '');
  }

  aboutToAppear(): void {
    this.syncContinueTarget();
    try {
      this.prefs = preferences.getPreferencesSync(this.getUIContext().getHostContext() as common.UIAbilityContext,
        { name: 'dshm_watch' });
      this.cache = new WatchCache((this.getUIContext().getHostContext() as common.UIAbilityContext).filesDir);
    } catch (_) { this.note = '排序存储不可用'; }
    companion.start(this.getUIContext().getHostContext() as common.UIAbilityContext);
    this.stopped = false;
    this.restoreDevices();
  }
  aboutToDisappear(): void {
    WatchGestures.disable();
    this.stopped = true;
    this.leave();
    this.lanes.forEach((lane: WatchLan) => lane.close());
    this.lanes.clear();
  }
  onPageShow(): void {
    WatchGestures.enable(this.getUIContext());
    this.restoreCrown();
    near.visible(true).catch(() => {});
    this.visible = true;
    this.schedule();
  }

  @Monitor('menu', 'answering', 'chat.composerEditing', 'chat.composerOpen', 'devices', 'sessionId', 'ordering', 'chat.pendingModel')
  restoreCrown(): void {
    if (this.devices) this.focus('watch_settings_arclist');
    else if (this.sessionId) {
      if (this.answering) this.focus('watch_questions');
      else if (this.menu) this.focus('watch_menu_arclist');
      else if (!this.chat.composerEditing) this.focus('watch_chat_arclist');
    } else if (this.ordering) this.focus('watch_folders_arclist');
    else this.focus(this.deck === 0 ? 'watch_settings_arclist' : 'watch_sessions_arclist');
  }
  onBackPress(): boolean {
    if (this.answering) { this.answering = false; return true; }
    if (this.devices && (this.connected || this.folders.length)) { this.devices = false; return true; }
    if (this.code && this.names.length) { this.leave(); this.devices = true; return true; }
    if (this.ordering) { this.closeOrder(); return true; }
    if (this.chat.recording || this.chat.starting) { this.finish(false); return true; }
    if (this.chat.pendingModel) { this.chat.pendingModel = undefined; return true; }
    if (this.menu) { this.menu = false; return true; }
    if (this.chat.composerOpen) { this.chat.closeComposer(); return true; }
    if (this.sessionId) { this.back(); return true; }
    return false;
  }

  private focus(id: string): void {
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      if (!this.visible || this.stopped) return;
      try {
        this.getUIContext().getFocusController().requestFocus(id);
      } catch (_) {
        // 过场动画期间目标可能尚未挂载，新页面申请焦点会取消这次重试。
        this.focusTimer = setTimeout(() => {
          if (!this.visible || this.stopped) return;
          try { this.getUIContext().getFocusController().requestFocus(id); } catch (_) {}
        }, 180);
      }
    }, 60);
  }

  private chatStatus(): string {
    if (!this.connected) return '正在重连…';
    return this.note || (this.chat.transcribing ? '正在转写…' : this.chat.sending ? '正在发送…' :
      this.chat.chatRunning ? '正在回复…' : !this.chat.feedRows.length ? (this.busy ? '加载对话…' : '开始对话') : '');
  }

  private lastChatIndex(): number {
    return Math.max(0, this.chat.feedRows.length + (this.older ? 1 : 0) - (this.chatStatus() ? 0 : 1));
  }

  private latest(): void {
    // More tokens must not postpone an already scheduled scroll.
    if (this.followTimer !== -1) return;
    this.followTimer = setTimeout(() => {
      this.followTimer = -1;
      if (!this.sessionId || !this.following) return;
      try { this.scroll.scrollToIndex(this.lastChatIndex(), false, ScrollAlign.CENTER); } catch (_) {}
    }, 16);
  }

  private schedule(): void {
    clearTimeout(this.poll);
    if (!this.sessionId || !this.visible || (!this.chat.chatRunning && this.retries <= 0)) return;
    this.poll = setTimeout(() => {
      if (this.busy || this.chat.recording || this.chat.starting || this.menu) { this.schedule(); return; }
      this.retries--;
      this.send('page');
    }, 2400);
  }

  private resetFeed(): void {
    clearTimeout(this.refreshTimer);
    this.history = [];
    this.older = false;
    this.windowSize = 24;
    this.pendingMessages = [];
    this.lastMessage = -1;
    this.outgoing = '';
    this.pendingId = '';
    this.direct = false;
    this.stream = '';
    this.lastAssistant = '';
    this.change = 0;
    this.questions = [];
    this.callId = '';
    this.answered = '';
    this.submitted = '';
    this.answering = false;
  }

  private renderFeed(): void {
    let rows = this.history;
    for (const item of this.pendingMessages) {
      rows = rows.concat(buildArcFeedRows(item.id, 'user', item.text, rows.length > 0,
        item.id === this.pendingId ? '发送中…' : '已送达主机'));
    }
    if (this.stream && this.stream.trim() !== this.lastAssistant) {
      rows = rows.concat(buildArcFeedRows('stream', 'assistant', this.stream, rows.length > 0, 'DSHM · 回复中'));
    }
    const lineCountChanged = rows.length !== this.chat.feedRows.length;
    this.chat.feedRows = rows;
    if (this.following && !this.answering && (lineCountChanged || !this.stream)) this.latest();
  }

  private refreshHistory(): void {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      if (!this.sessionId || !this.visible) return;
      if (this.busy || this.menu || this.chat.recording || this.chat.starting) { this.refreshHistory(); return; }
      this.send('page');
    }, 65);
  }

  private applyPush(frame: Reply): void {
    if (!this.sessionId || frame.id !== this.sessionId || !this.connected) return;
    if (frame.callId !== this.callId) {
      this.callId = frame.callId;
      this.questions = frame.callId && frame.callId !== this.answered ? frame.questions : [];
      this.answering = this.questions.length > 0 && !this.chat.recording && !this.chat.composerOpen && !this.menu;
      if (this.answering) { this.focus('watch_questions'); WatchHaptics.tap(); }
    }
    if (frame.prefix !== undefined) {
      if (frame.prefix !== this.stream.length) {
        this.refreshHistory();
        return;
      }
      frame.stream = this.stream + frame.stream;
    }
    if (frame.stream !== this.stream) {
      this.stream = frame.stream;
      if (this.stream) {
        this.chat.chatRunning = true;
        this.renderFeed();
        // Push is live. Defer the fallback history poll until there is a gap.
        this.schedule();
      }
    }
    if (this.change !== frame.change) {
      this.change = frame.change;
      this.refreshHistory();
    }
  }

  private back(): void {
    if (this.busy && this.action !== 'page' && this.action !== 'list') return;
    const listing = this.busy && this.action === 'list';
    if (!listing) {
      clearTimeout(this.timeout);
      this.busy = false;
    }
    clearTimeout(this.poll);
    this.finish(false);
    this.menu = false;
    this.pull = 0;
    this.title = '';
    this.resetFeed();
    this.sessionId = '';
    this.chat.feedRows = [];
    this.chat.closeComposer();
    this.chat.draftText = '';
    if (!listing && this.connected) this.send('list');
    this.focus('watch_sessions_arclist');
  }

  private showFolders(folders: Folder[]): void {
    const current = this.folders[this.deck - 2]?.id;
    let ids: string[] = [];
    try { ids = JSON.parse(this.prefs?.getSync('folderOrder-' + this.slot, '[]') as string) as string[]; } catch (_) {}
    this.folders = orderedFolders(folders, ids);
    if (this.deck > 1) this.deck = this.folders.findIndex(f => f.id === current) + 2;
  }

  private showHistory(items: WatchMessage[]): void {
    this.older = items.length > this.windowSize;
    let rows: WatchArcRow[] = [];
    this.pendingMessages = unconfirmed(this.pendingMessages, items);
    for (const item of items.slice(-this.windowSize)) {
      this.lastMessage = Math.max(this.lastMessage, Number(item.id));
      rows = rows.concat(buildArcFeedRows(item.id, item.title === '我' ? 'user' : 'assistant',
        item.text, rows.length > 0, item.title + watchTime(item.time)));
    }
    this.history = rows;
    const last = items[items.length - 1];
    this.lastAssistant = last?.title === 'DSHM' ? last.text.trim() : '';
    this.renderFeed();
  }

  private open(id: string, name: string, running: boolean): void {
    if ((this.busy && this.action !== 'list') || this.ordering || !id || this.sessionId) return;
    this.resetFeed();
    this.sessionId = id;
    this.title = this.chat.title = name;
    this.chat.modelChoices = [];
    this.chat.activeModel = '';
    this.chat.activeProvider = '';
    this.chat.activeEffort = '';
    this.chat.pendingModel = undefined;
    this.chat.back = () => {
      if (this.chat.pendingModel) this.chat.pendingModel = undefined;
      else { this.menu = false; this.focus('watch_chat_arclist'); }
    };
    this.chat.reload = () => {
      if (!this.busy) { this.menu = false; this.send('page'); }
    };
    this.chat.select = (model: DshrcModelOption, effort: string) => {
      if (!this.busy) this.send('selectModel', '', model, effort);
    };
    this.chat.chatRunning = running;
    this.following = true;
    this.retries = 0;
    this.chat.sendText = (text: string) => {
      if (!this.busy && text.trim()) this.sendMessage(text, false);
    };
    this.chat.stopCurrentChat = () => this.send('stop');
    this.chat.beginVoiceRecord = () => { if (!this.busy) this.record(); };
    this.chat.finishVoiceRecord = (action: string) => {
      this.direct = action === 'send';
      this.chat.voiceSlideAction = 'none';
      this.finish(action !== 'cancel');
    };
    const items = this.cache.history(this.slot, id);
    if (items.length) {
      this.showHistory(items);
      console.info('[WatchCache] restored conversation');
    }
    if (this.connected && !this.busy) this.send('page');
    this.focus('watch_chat_arclist');
  }

  private move(id: string, delta: number): void {
    const current = this.folders[this.deck - 2]?.id;
    this.folders = moveFolder(this.folders, id, delta);
    if (this.deck > 1) this.deck = this.folders.findIndex(f => f.id === current) + 2;
    try {
      this.prefs?.putSync('folderOrder-' + this.slot, JSON.stringify(this.folders.map(f => f.id)));
      this.prefs?.flush().catch(() => { this.note = '排序保存失败'; });
    } catch (_) { this.note = '排序保存失败'; }
  }

  private closeOrder(): void {
    this.ordering = false;
    this.focus(this.deck === 0 ? 'watch_settings_arclist' : 'watch_sessions_arclist');
  }

  private sortFolders(): void {
    if (this.busy || !this.folders.length) return;
    WatchHaptics.tap();
    this.ordering = true;
    this.focus('watch_folders_arclist');
  }
  onPageHide(): void { WatchGestures.disable(); near.visible(false).catch(() => {}); this.visible = false; clearTimeout(this.poll); this.finish(false); }

  private leave(): void {
    this.generation++;
    this.syncing = false;
    this.pull = 0;
    clearTimeout(this.retry);
    this.chat.pendingModel = undefined;
    this.finish(false);
    clearTimeout(this.timeout);
    clearInterval(this.handshake);
    if (this.lan && this.lanes.get(this.slot) !== this.lan) this.lan.close();
    this.lan = undefined;
    this.suffix = '';
    companion.code = '';
    companion.offer = '';
    const old = this.channel;
    this.channel = undefined;
    if (old) {
      old.off('change');
      old.off('status');
      old.setSessionId('').catch(() => {});
    }
    this.connected = false;
    this.busy = false;
    clearTimeout(this.focusTimer);
    clearTimeout(this.followTimer);
    this.followTimer = -1;
    clearTimeout(this.poll);
    this.folders = [];
    this.listScrollPositions.clear();
    this.chat = new WatchConversation();
    this.peer = '';
    this.deck = 1;
    this.ordering = false;
    this.menu = false;
    this.resetFeed();
    this.sessionId = '';
    this.title = '';
    this.note = '';
    this.code = '';
  }

  private async restoreDevices(): Promise<void> {
    const records = await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((slot: number) =>
      SecretStore.load('watch-peer-' + slot)));
    if (this.stopped) return;
    for (let i = 0; i < records.length; i++) {
      const saved = records[i];
      if (saved.state === SecretLoadState.UNAVAILABLE) {
        this.note = '请解锁手表';
        this.retry = setTimeout(() => this.restoreDevices(), 4000);
        return;
      }
      if (saved.state !== SecretLoadState.FOUND) continue;
      this.credentials.set(i, saved.value);
      this.names[i] = this.prefs?.getSync('device-' + i, '主机 ' + (i + 1)) as string;
    }
    this.restoring = false;
    this.note = '';
    if (!this.credentials.size) { this.join(); return; }
    this.paired = true;
    this.slot = Number(this.prefs?.getSync('activeHost', 0));
    if (!this.credentials.has(this.slot)) this.slot = this.names.findIndex(name => !!name);
    this.devices = false;
    this.showFolders(this.cache.directory(this.slot));
    if (this.folders.length) console.info('[WatchCache] restored directory');
    this.credentials.forEach((key: string, i: number) => this.listen(i, key));
  }

  private addDevice(): void {
    if (this.credentials.size >= 8) return;
    this.leave();
    let free = 0;
    while (this.credentials.has(free)) free++;
    this.slot = free;
    this.devices = false;
    this.paired = false;
    this.join();
  }

  private async unpair(i: number): Promise<void> {
    const lane = this.lanes.get(i);
    this.lanes.delete(i);
    this.credentials.delete(i);
    this.cache.clear(i);
    this.prefs?.deleteSync('folderOrder-' + i);
    this.prefs?.deleteSync('device-' + i);
    this.prefs?.deleteSync('project-' + i);
    this.prefs?.flush().catch(() => {});
    lane?.close();
    this.online = this.online.filter(n => n !== i);
    this.names[i] = '';
    if (i === this.slot) this.leave();
    await SecretStore.remove('watch-peer-' + i);
    if (!this.credentials.size) { this.names = []; this.addDevice(); }
    else if (i === this.slot) this.chooseHost(this.names.findIndex(name => !!name));
  }

  private switchHost(i: number): void {
    const lane = this.lanes.get(i);
    if (!lane?.ready) return;
    if (i !== this.slot || this.connected) {
      this.leave();
      this.slot = i;
      this.showFolders(this.cache.directory(i));
    }
    this.paired = true;
    this.devices = false;
    this.lan = lane;
    this.prefs?.putSync('activeHost', i);
    this.prefs?.flush();
    this.send('list');
  }

  private async listen(i: number, saved: string, hello?: Command): Promise<void> {
    if (this.stopped || (saved && this.credentials.get(i) !== saved)) return;
    const lane = new WatchLan();
    if (saved) this.lanes.set(i, lane);
    else this.lan = lane;
    lane.receive = (raw: string): void => {
      if (!raw) {
        this.transports[i] = lane.transport();
        if (saved) {
          this.online = this.online.filter(n => n !== i).concat([i]);
          if (!this.connected && !this.code && !this.busy && (i === this.slot || !this.credentials.has(this.slot))) {
            this.switchHost(i);
          } else {
            const probe = new Command();
            probe.action = 'list';
            probe.seq = ++this.seqCounter;
            lane.send(JSON.stringify(probe)).catch(() => lane.fail());
          }
        } else if (hello && this.lan === lane) {
          clearInterval(this.handshake);
          this.syncing = true;
          clearTimeout(this.timeout);
          this.timeout = setTimeout(() => lane.fail(), 30000);
          lane.send(JSON.stringify(hello)).catch(() => lane.fail());
        }
        return;
      }
      if (this.lan === lane) this.receive(raw);
      else {
        try {
          const reply = JSON.parse(raw) as Reply;
          if (reply.device && this.lanes.get(i) === lane) this.updateDevice(i, reply.device);
        } catch (_) {}
      }
    };
    lane.lost = (): void => {
      if (this.stopped) return;
      if (this.lanes.get(i) !== lane && this.lan !== lane) return;
      if (this.lanes.get(i) === lane) this.lanes.delete(i);
      this.online = this.online.filter(n => n !== i);
      if (this.lan === lane) {
        if (this.credentials.has(i) && this.folders.length) {
          this.lan = undefined;
          this.connected = false;
          clearTimeout(this.timeout);
          clearTimeout(this.poll);
          this.busy = false;
          this.finish(false);
          this.chat.sending = false;
          this.chat.transcribing = false;
          this.chat.selectingModel = false;
          this.menu = false;
          this.answering = false;
          if (this.pendingId) this.sendFailed();
        } else {
          this.leave();
          this.devices = this.credentials.size > 0;
          if (!this.devices) this.retry = setTimeout(() => this.join(), 2000);
          this.note = '连接已断开';
        }
      }
      const key = this.credentials.get(i);
      if (key) setTimeout(() => this.listen(i, key), 600);
    };
    try {
      const suffix = await lane.listen(saved, i, this.getUIContext().getHostContext() as common.UIAbilityContext);
      if (!saved && this.lan === lane) {
        companion.code = this.code;
        companion.offer = this.suffix = suffix;
      }
    } catch (_) {
      if (saved) lane.fail();
      else lane.close();
      console.warn('[WatchLink] LAN unavailable');
    }
  }

  private async join(): Promise<void> {
    this.busy = true;
    const gen = this.generation;
    try {
      const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const bytes = cryptoFramework.createRandom().generateRandomSync(4).data;
      this.code = (new DataView(bytes.buffer).getUint32(0) % 100000000).toString().padStart(8, '0');
      this.note = '';
      this.timeout = setTimeout(() => {
        this.leave();
        if (this.credentials.size) this.devices = true;
        else this.note = '配对码已过期';
      }, 120000);
      const hello = new Command();
      hello.action = this.action = 'list';
      hello.seq = this.seq = ++this.seqCounter;
      await this.listen(this.slot, '', hello);
      if (gen !== this.generation || this.connected) return;
      // The optional distributed object must never block a companion or Wi-Fi connection.
      const p = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(ctx,
        ['ohos.permission.DISTRIBUTED_DATASYNC']);
      if (gen !== this.generation || this.connected || p.authResults[0] !== 0) return;
      const link = distributedDataObject.create(ctx, new Fields()) as Channel;
      this.channel = link;
      link.on('change', (_s: string, fields: string[]) => {
        if (!this.lan?.ready && this.channel === link && fields.includes('response')) this.receive(link.response);
      });
      link.on('status', (_s: string, net: string, status: string) => {
        if (this.channel !== link || this.lan?.ready) return;
        if (status === 'offline' || (this.peer && this.peer !== net)) {
          if (!this.connected) { this.syncing = false; return; }
          this.leave();
          this.note = '主机已断开';
        } else if (status === 'online') {
          this.peer = net;
          this.syncing = true;
          console.info('[WatchLink] peer online');
        }
      });
      await link.setSessionId('dshm_watch_' + this.code);
      if (this.channel !== link || this.lan?.ready) return;
      const announce = (): void => {
        if (this.channel !== link || this.connected) return;
        hello.attempt++;
        link.request = JSON.stringify(hello);
        if (hello.attempt === 1) console.info('[WatchLink] sent discovery');
      };
      this.handshake = setInterval(announce, 2500);
      announce();
    } catch (_) {
      if (this.generation === gen && !this.suffix) {
        this.leave();
        this.note = '请检查附近设备连接';
      }
    }
  }

  private setFollowing(next: boolean): void {
    if (next === this.following) return;
    this.getUIContext().animateTo({ duration: 200, curve: Curve.EaseOut }, () => {
      this.following = next;
    });
  }

  private endPull(open: boolean): void {
    this.getUIContext().animateTo({ duration: 180, curve: Curve.EaseOut }, () => {
      this.pull = 0;
    });
    if (open) this.openMenu();
  }

  private openMenu(): void {
    if (!this.connected || this.menu || this.chat.recording || this.chat.sending) return;
    WatchHaptics.tap();
    this.menu = true;
    this.focus('watch_menu_arclist');
    if (!this.busy) this.send('models');
  }

  private sendMessage(text: string, fromVoice: boolean): void {
    if (!text.trim() || this.busy || !this.connected) return;
    this.direct = fromVoice;
    this.outgoing = text.trim();
    this.pendingId = 'pending-' + (++this.seqCounter);
    this.pendingMessages.push({ id: this.pendingId, text: this.outgoing, after: this.lastMessage, requestId: '' });
    this.following = true;
    this.chat.closeComposer();
    this.renderFeed();
    this.send('send');
  }

  private sendFailed(): void {
    this.pendingMessages = this.pendingMessages.filter(m => m.id !== this.pendingId);
    this.pendingId = '';
    if (this.direct) {
      this.chat.draftText = [this.chat.draftText, this.outgoing].filter(t => !!t).join(' ');
    }
    this.outgoing = '';
    this.direct = false;
    this.renderFeed();
  }

  private send(action: string, audioData: string = '', model?: DshrcModelOption, effort: string = '', answers: Answer[] = []): void {
    if ((!this.channel && !this.lan?.ready) || (this.busy && this.connected)) return;
    if (this.chat.recording || this.chat.starting) return;
    clearTimeout(this.timeout);
    const cmd = new Command();
    cmd.seq = this.seq = ++this.seqCounter;
    cmd.action = action;
    cmd.id = action === 'create' ? this.folders[this.deck-2].id : this.sessionId;
    cmd.audio = audioData;
    if (model) { cmd.provider = model.provider; cmd.model = model.model; cmd.reasoningEffort = effort; this.chat.selectingModel = true; }
    if (action === 'answer') {
      this.submitted = cmd.callId = this.callId;
      cmd.answers = answers;
    }
    if (action === 'send') cmd.text = this.outgoing;
    this.action = action;
    this.busy = true;
    this.chat.transcribing = action === 'voice';
    this.chat.sending = action === 'send' || action === 'stop';
    this.note = '';
    const lan = this.lan;
    if (lan?.ready) {
      if (lan.transport() === '星闪直连' && action === 'page' && this.credentials.has(this.slot)) {
        cmd.since = this.lastMessage;
      }
      const raw = action === 'page' || action === 'send' ?
        JSON.stringify({ seq: cmd.seq, action: cmd.action, id: cmd.id, text: cmd.text, since: cmd.since }) : JSON.stringify(cmd);
      lan.send(raw).catch(() => lan.fail());
    }
    else if (this.channel) this.channel.request = JSON.stringify(cmd);
    this.timeout = setTimeout(() => {
      if (!this.connected && this.paired) { this.lan?.fail(); return; }
      if (!this.connected) this.leave();
      this.busy = false;
      this.chat.transcribing = false;
      this.chat.sending = false;
      this.chat.selectingModel = false;
      if (action === 'send') this.sendFailed();
      this.note = action === 'send' ? '发送结果未知，请先刷新' : '请求超时';
    }, action === 'voice' && lan?.transport() === '星闪直连' ? 240000 : 30000);
  }

  private updateDevice(i: number, name: string): void {
    if (!name || this.names[i] === name) return;
    this.names[i] = name;
    this.prefs?.putSync('device-' + i, name);
    this.prefs?.flush();
  }

  private receive(raw: string): void {
    let reply: Reply;
    try { reply = JSON.parse(raw) as Reply; } catch (_) { return; }
    if (reply.push) { this.applyPush(reply); return; }
    if (reply.seq !== this.seq || !this.busy) return;
    clearTimeout(this.timeout);
    this.busy = false;
    this.chat.transcribing = false;
    this.chat.sending = false;
    this.chat.selectingModel = false;
    if (this.action === 'list' && reply.device) {
      this.updateDevice(this.slot, reply.device);
      this.transports[this.slot] = this.lan?.transport() || '鸿蒙多设备协同';
    }
    if (reply.remember && this.lan?.ready && /^[A-Za-z0-9_-]{43}$/.test(reply.remember)) {
      const i = this.slot;
      const key = reply.remember;
      this.cache.clear(i);
      this.credentials.set(i, key);
      this.lanes.set(i, this.lan);
      this.online = this.online.filter(n => n !== i).concat([i]);
      if (!reply.device) this.updateDevice(i, '主机 ' + (i + 1));
      this.prefs?.putSync('activeHost', i);
      this.prefs?.flush();
      SecretStore.save('watch-peer-' + i, key).then((ok: boolean) => {
        console.info('[WatchLink] watch remembered ' + ok);
        if (!ok) this.note = '未能保存配对';
      });
      this.paired = true;
    }
    if (!reply.ok && this.action === 'list' && !this.connected && this.paired && this.lan?.ready) {
      // Authenticated transport is healthy even when the host has not started its session service yet.
      const lane = this.lan;
      const seq = this.seq;
      this.syncing = true;
      this.note = '等待主机就绪…';
      clearTimeout(this.retry);
      this.retry = setTimeout(() => {
        if (this.lan === lane && lane.ready && this.seq === seq && !this.busy) this.send('list');
      }, this.syncDelay);
      this.syncDelay = Math.min(5000, this.syncDelay * 2);
      return;
    }
    if (!reply.ok) {
      this.menu = false;
      this.chat.pendingModel = undefined;
      if (!this.connected && this.paired) { this.lan?.fail(); return; }
      if (!this.connected) this.leave();
      if (this.action === 'send') this.sendFailed();
      this.note = this.action === 'voice' ? '转写失败，请检查主机语音设置' :
        this.action === 'send' ? '发送失败，已保留草稿' : '操作失败，请检查主机';
      return;
    }
    clearInterval(this.handshake);
    if (!this.lan?.ready) this.lan?.close();
    this.syncing = false;
    this.connected = true;
    this.syncDelay = 350;
    this.code = '';
    this.suffix = '';
    companion.code = '';
    companion.offer = '';
    this.note = '';
    if (this.action === 'answer') {
      this.answered = this.submitted;
      if (this.callId === this.answered) { this.answering = false; this.questions = []; }
      this.retries = 5;
      this.send('page');
    } else if (this.action === 'create') {
      this.open(reply.id, '新对话', false);
    } else if (this.action === 'send' || this.action === 'stop') {
      if (this.action === 'send') {
        const item = this.pendingMessages.find(m => m.id === this.pendingId);
        if (item) item.requestId = reply.requestId || '';
        if (!this.direct && this.chat.draftText.trim() === this.outgoing) this.chat.draftText = '';
        this.pendingId = '';
        this.outgoing = '';
        this.direct = false;
        this.renderFeed();
      }
      this.retries = 5;
      this.send('page');
    } else if (this.action === 'models') {
      this.chat.modelChoices = reply.models;
      this.chat.activeModel = reply.text;
      this.chat.activeProvider = reply.provider;
      this.chat.activeEffort = reply.reasoningEffort || '';
    } else if (this.action === 'selectModel') {
      this.chat.activeModel = reply.text;
      this.chat.activeProvider = reply.provider;
      this.chat.activeEffort = reply.reasoningEffort || '';
      this.chat.pendingModel = undefined;
      WatchHaptics.success();
      this.menu = false;
      this.schedule();
    } else if (this.action === 'voice') {
      if (this.direct) {
        this.sendMessage(reply.text, true);
      } else {
        this.chat.draftText = [this.chat.draftText, reply.text].filter(t => !!t).join(' ');
        this.chat.composerOpen = true;
      }
    } else if (this.action === 'list') {
      this.chat.hasAsr = reply.voice && canIUse('SystemCapability.Multimedia.Audio.Capturer');
      this.showFolders(reply.folders);
      if (this.credentials.has(this.slot)) this.cache.saveDirectory(this.slot, reply.folders);
      if (this.sessionId) this.send('page');
    } else {
      this.chat.hasAsr = reply.voice && canIUse('SystemCapability.Multimedia.Audio.Capturer');
      this.chat.chatRunning = reply.running;
      this.showHistory(this.credentials.has(this.slot) ?
        this.cache.merge(this.slot, this.sessionId, reply.items) : reply.items);
      if (this.menu) this.send('models');
      this.schedule();
    }
  }

  private async record(): Promise<void> {
    const gen = this.generation;
    this.chat.starting = true;
    this.direct = false;
    this.chat.recordSeconds = 0;
    try {
      const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const p = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(ctx, ['ohos.permission.MICROPHONE']);
      if (p.authResults[0] !== 0 || gen !== this.generation) throw new Error();
      if (!this.chat.starting) return;
      const cap = await audio.createAudioCapturer({
        streamInfo: { samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000, channels: audio.AudioChannel.CHANNEL_1,
          sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE, encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW },
        capturerInfo: { source: audio.SourceType.SOURCE_TYPE_MIC, capturerFlags: 0 }
      });
      if (gen !== this.generation || !this.chat.starting) { await cap.release(); return; }
      this.recorder = cap;
      this.pcmSize = 0;
      cap.on('readData', (buf: ArrayBuffer) => {
        if (cap !== this.recorder) return;
        const data = new Uint8Array(buf).slice(0, this.pcm.length - this.pcmSize);
        this.pcm.set(data, this.pcmSize);
        this.pcmSize += data.length;
      });
      await cap.start();
      if (cap !== this.recorder) return;
      this.chat.recording = true;
      this.tick = setInterval(() => { this.chat.recordSeconds++; }, 1000);
      this.stopTimer = setTimeout(() => this.chat.finishVoiceRecord(this.chat.voiceSlideAction), 8000);
    } catch (_) {
      this.finish(false);
      this.note = '麦克风不可用';
    } finally { this.chat.starting = false; }
  }

  private finish(submit: boolean): void {
    this.chat.starting = false;
    clearInterval(this.tick);
    clearTimeout(this.stopTimer);
    const cap = this.recorder;
    this.recorder = undefined;
    this.chat.recording = false;
    if (!cap) return;
    cap.stop().catch(() => {}).then(() => cap.release()).catch(() => {});
    if (submit && this.pcmSize) this.send('voice', new util.Base64Helper().encodeToStringSync(this.pcm.slice(0, this.pcmSize)));
    this.pcm.fill(0);
  }

  private hosts(): WatchHostRecord[] {
    const records: WatchHostRecord[] = [];
    const online = this.online;
    const selected = this.slot;
    this.names.forEach((name: string, i: number) => {
      if (!name) return;
      const current = selected === i;
      const active = online.includes(i) && !!this.lanes.get(i)?.ready;
      const method = active ? this.lanes.get(i)?.transport() || this.transports[i] : '';
      const state = active ? (method || '已连接') : '正在重连';
      records.push({ id: i, name: name, status: (current ? '当前 · ' : active ? '已连接 · ' : '') + state,
        online: active, current: current });
    });
    return records;
  }

  private chooseHost(i: number): void {
    if (this.busy && this.action !== 'list') return;
    if (!this.credentials.has(i)) return;
    this.leave();
    this.slot = i;
    this.prefs?.putSync('activeHost', i);
    this.prefs?.flush().catch(() => {});
    this.paired = true;
    this.devices = false;
    this.showFolders(this.cache.directory(i));
    this.deck = 1;
    if (this.lanes.get(i)?.ready) {
      this.switchHost(i);
      return;
    }
  }

  @Builder
  deviceList() {
    WatchComputerPage({
      hosts: this.hosts(), activeHostId: this.slot, selected: this.devices || this.deck === 0,
      connected: this.connected, pairBusy: this.busy,
      switchHost: (i: number) => this.chooseHost(i),
      openOrder: () => { this.devices = false; this.sortFolders(); },
      openShare: () => this.addDevice(),
      removeCurrent: () => this.unpair(this.slot)
    })
  }

  @Builder
  pairing() {
    if (this.restoring || this.syncing || this.paired) {
      Column({ space: 8 }) {
        LoadingProgress().width(36).height(36).color('#70C7FF')
        Text(this.note || (this.restoring ? '正在查找设备' : '连接中…')).fontColor(Color.White).fontSize(15)
        if (!this.restoring) {
          Text(this.syncing || this.busy ? '正在同步项目' : this.names[this.slot]).fontColor('#94A3B8').fontSize(12).maxLines(1)
          if (this.paired) {
            Button('切换设备').height(30).fontSize(12).onClick(() => { this.devices = true; })
          } else {
            Button('取消').height(30).fontSize(12).onClick(() => this.leave())
          }
        }
      }.width('78%')
        .transition(TransitionEffect.OPACITY.animation({ duration: 160, curve: Curve.EaseOut }))
    } else if (this.code && this.suffix) {
      WatchPairCode({ uri: 'dshm-watch:' + this.code + this.suffix, code: this.code })
    } else {
      Column({ space: 10 }) {
        if (this.busy) {
          LoadingProgress().width(28).height(28).color('#70C7FF')
        }
        Text('DSHM').fontColor(Color.White).fontWeight(700).fontSize(16)
        Text(this.note || '准备配对…').fontColor('#94A3B8').fontSize(12).textAlign(TextAlign.Center)
        Button(this.busy ? '取消' : '重新配对').height(30).fontSize(12).onClick(() => {
          if (this.busy) this.leave(); else this.join();
        })
      }.width('78%')
    }
  }

  @Builder
  directory() {
    Swiper() {
      this.deviceList()
      WatchSessionPage({
        tab: allConversations(this.folders), active: this.deck === 1, busy: this.busy || !this.connected, reconnecting: !this.connected,
        savedIndex: this.savedListIndex('overview'),
        onSaveScrollIndex: (idx: number) => this.saveListIndex('overview', idx),
        refresh: () => this.send('list'), order: () => this.sortFolders(),
        openChat: (item: Session) => this.open(item.id, item.title, item.running)
      })
      Repeat(this.folders).each((cell: RepeatItem<Folder>) => {
        WatchSessionPage({
          tab: cell.item, active: this.deck === cell.index + 2, busy: this.busy || !this.connected, reconnecting: !this.connected,
          savedIndex: this.savedListIndex(cell.item.id),
          onSaveScrollIndex: (idx: number) => this.saveListIndex(cell.item.id, idx),
          refresh: () => this.send('list'), order: () => this.sortFolders(),
          createChat: () => { if (!this.ordering) this.send('create'); },
          openChat: (item: Session) => this.open(item.id, item.title, item.running)
        })
      }).key((folder: Folder) => this.slot + '/' + folder.id)
    }.index(this.deck).loop(false).disableSwipe(this.ordering)
      .priorityGesture(LongPressGesture({ duration: 480, repeat: false }).onAction(() => { if (this.deck > 0) this.sortFolders(); }))
      .indicator(this.deck === 0 ? false : new DotIndicator()
        .itemWidth(4).itemHeight(4).selectedItemWidth(10).selectedItemHeight(4)
        .color('#44FFFFFF').selectedColor('#38BDF8').bottom(8).maxDisplayCount(7))
      .width('100%').height('100%')
      .transition(TransitionEffect.OPACITY.combine(TransitionEffect.scale({ x: 0.95, y: 0.95 }))
        .animation({ duration: 200, curve: Curve.EaseOut }))
      .onChange((idx: number) => {
        if (this.ordering) return;
        this.deck = idx;
        WatchHaptics.tap();
        this.restoreCrown();
      })
    if (this.ordering) {
      FolderOrder({ initialId: this.folders[this.deck - 2]?.id, folders: this.folders,
        move: (id: string, delta: number) => this.move(id, delta),
        done: () => this.closeOrder()
      })
    }
    if (this.note) {
      Text(this.note).fontColor('#FCA5A5').fontSize(11).backgroundColor(Color.Black)
        .onClick(() => { this.note = ''; })
    }
  }

  @Builder
  conversation() {
    Stack({ alignContent: Alignment.Bottom }) {
      ArcList({ initialIndex: this.lastChatIndex(), scroller: this.scroll }) {
        if (this.older) {
          ArcListItem() {
            Button('更早的消息').fontSize(11).height(28).backgroundColor('#141A26')
              .onClick(() => {
                const count = this.chat.feedRows.length;
                this.setFollowing(false);
                this.windowSize += 24;
                this.showHistory(this.cache.history(this.slot, this.sessionId));
                this.scroll.scrollToIndex(this.chat.feedRows.length - count, false, ScrollAlign.CENTER);
              })
          }
        }
        ForEach(this.chat.feedRows, (row: WatchArcRow) => {
          ArcListItem() { buildWatchMessageRow(row) }
        }, (row: WatchArcRow) => row.id.startsWith('stream:') ? JSON.stringify(row) : row.id + ':' + (row.timeText || '') + ':' + row.gapBefore)
        if (this.chatStatus()) {
          ArcListItem() {
            Text(this.chatStatus()).width('84%').textAlign(TextAlign.Start)
              .fontSize(11.5).fontColor(this.note ? '#FCA5A5' : '#94A3B8')
          }
        }
      }.id('watch_chat_arclist').space(LengthMetrics.vp(1)).width('100%').height('100%')
        .onAppear(() => { this.restoreCrown(); this.latest(); })
        .onScrollIndex((_start: number, _end: number, center: number) => {
          if (this.followTimer === -1 && center >= 0) this.setFollowing(center >= this.lastChatIndex());
        })
        .enableScrollInteraction(!this.chat.recording && !this.menu)
        .scrollBar(BarState.Off).fadingEdge(false).focusable(!this.answering && !this.menu && !this.chat.composerEditing)
        .focusOnTouch(true).defaultFocus(!this.answering && !this.menu && !this.chat.composerEditing)
        .digitalCrownSensitivity(CrownSensitivity.HIGH)
      Column({ space: 1 }) {
        Text(this.title).fontSize(12).width('56%').fontColor('#F8FAFC').fontWeight(700)
          .maxLines(1).textAlign(TextAlign.Center).textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(this.folders.find(f => f.sessions.some(s => s.id === this.sessionId))?.name || this.folders[this.deck-2]?.name || '全部项目').fontSize(10.5).width('72%').fontColor('#94A3B8')
          .maxLines(1).textAlign(TextAlign.Center).textOverflow({ overflow: TextOverflow.Ellipsis })
      }.width('100%').height(48).padding({ top: 14 }).position({ x: 0, y: 0 })
        .linearGradient({ direction: GradientDirection.Bottom,
          colors: [['#000000', 0], ['#000000', 0.86], ['#00000000', 1]] })
        .translate({ y: this.pull })
        .onClick(() => this.openMenu())
        .priorityGesture(PanGesture({ direction: PanDirection.Down, distance: 12 })
          .onActionUpdate((event: GestureEvent) => {
            if (!this.chat.recording && !this.chat.sending) this.pull = Math.min(32, Math.max(0, event.offsetY * 0.62));
          })
          .onActionEnd((event: GestureEvent) => this.endPull(event.offsetY >= 22 || event.velocityY > 480))
          .onActionCancel(() => this.endPull(false)))
      if (this.connected) {
        WatchReplyBar({ chat: this.chat, shortcuts: !this.answering && !this.menu, following: this.following,
          focusKeyboard: () => this.focus('watch_composer_input'),
          onLatest: () => { this.setFollowing(true); this.latest(); this.restoreCrown(); }
        })
      }
      if (this.questions.length && !this.menu && !this.answering && !this.chat.composerOpen) {
        Button('回答提问').height(29).fontSize(12).backgroundColor('#175743')
          .margin({ bottom: 46 }).onClick(() => { this.answering = true; this.focus('watch_questions'); })
      }
      if (this.answering && this.questions.length) {
        WatchQuestions({ questions: this.questions, busy: this.busy, error: this.note,
          dismiss: () => { this.answering = false; },
          submit: (answers: Answer[]) => this.send('answer', '', undefined, '', answers)
        }).transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: 28 }))
          .animation({ duration: 180, curve: Curve.EaseOut }))
      } else if (this.menu) {
        WatchChatMenu({ chat: this.chat, closeChat: () => this.back() })
          .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: -32 }))
            .animation({ duration: 180, curve: Curve.EaseOut }))
      }
    }.width('100%').height('100%')
      .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ x: 36 }))
        .animation({ duration: 200, curve: Curve.EaseOut }))
  }

  build() {
    Stack() {
      if (this.devices) {
        this.deviceList()
      } else if (!this.connected && !this.folders.length && !this.sessionId) {
        this.pairing()
      } else if (this.sessionId) {
        this.conversation()
      } else {
        this.directory()
      }
    }.width('100%').height('100%').backgroundColor(Color.Black)
  }
}
